import calendar
import uuid
from datetime import date
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from django.db import transaction as db_transaction
from django.db.models import ProtectedError
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    Account,
    Category,
    CategoryBudget,
    MonthlySavingsSnapshot,
    RecurringRule,
    SavingsGoal,
    Transaction,
)
from .serializers import (
    AccountSerializer,
    CategoryBudgetSerializer,
    CategorySerializer,
    RecurringRuleSerializer,
    SavingsGoalSerializer,
    TransactionSerializer,
)
from .phase4_services import (
    build_csv_export,
    compute_analytics_leaks,
    export_user_backup_json,
    parse_natural_transaction,
    restore_user_backup_json,
)
from .services import (
    MONTH_NAMES_ES,
    ZERO,
    build_dashboard_payload,
    build_savings_overview_payload,
    compute_account_balances,
    compute_budgets_summary,
    compute_financial_snapshot,
    compute_goals_progress,
    compute_month_savings_metrics,
    compute_recurring_month_status,
    evaluate_transaction_alerts,
    format_currency_simple,
    get_min_available_threshold,
    get_rule_occurrences_for_month,
    get_user_preferences,
    is_month_closed,
    recalculate_savings_cascade,
)


def _user_currency(user) -> str:
    return get_user_preferences(user).get("currency", "COP")


def _parse_year_month(request) -> tuple[int, int]:
    today = timezone.localdate()
    year = int(request.query_params.get("year", today.year))
    month = int(request.query_params.get("month", today.month))
    if not (1 <= month <= 12) or not (2000 <= year <= 2100):
        raise ValueError("Invalid year/month")
    return year, month


class AccountViewSet(viewsets.ModelViewSet):
    serializer_class = AccountSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Account.objects.filter(owner=self.request.user)

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["balances"] = compute_account_balances(self.request.user)
        return ctx

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            self.perform_destroy(instance)
        except ProtectedError:
            return Response(
                {"detail": "No puedes eliminar una cuenta que tiene movimientos o reglas fijas asociadas."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class CategoryViewSet(viewsets.ModelViewSet):
    serializer_class = CategorySerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = Category.objects.filter(owner=self.request.user)
        kind = self.request.query_params.get("kind")
        if kind in {Category.Kind.EXPENSE, Category.Kind.INCOME}:
            qs = qs.filter(kind=kind)
        return qs

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


class CategoryBudgetViewSet(viewsets.ModelViewSet):
    serializer_class = CategoryBudgetSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return CategoryBudget.objects.filter(owner=self.request.user).select_related("category")

    def list(self, request, *args, **kwargs):
        try:
            year, month = _parse_year_month(request)
        except ValueError:
            return Response(
                {"detail": "Parámetros year y month inválidos."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        items = compute_budgets_summary(request.user, year, month)
        return Response({"year": year, "month": month, "budgets": items})

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


class RecurringRuleViewSet(viewsets.ModelViewSet):
    serializer_class = RecurringRuleSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return RecurringRule.objects.filter(owner=self.request.user).select_related(
            "account", "category"
        )

    def list(self, request, *args, **kwargs):
        try:
            year, month = _parse_year_month(request)
        except ValueError:
            return Response(
                {"detail": "Parámetros year y month inválidos."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        summary = compute_recurring_month_status(request.user, year, month)
        return Response(
            {
                "year": year,
                "month": month,
                "pending_fixed_expenses": str(summary["pending_fixed_expenses"]),
                "paid_fixed_expenses": str(summary["paid_fixed_expenses"]),
                "pending_fixed_count": summary["pending_fixed_count"],
                "rules": summary["rules"],
            }
        )

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)

    @action(detail=True, methods=["post"], url_path="log")
    def log_occurrence(self, request, pk=None):
        rule = self.get_object()
        today = timezone.localdate()
        try:
            year = int(request.data.get("year", today.year))
            month = int(request.data.get("month", today.month))
        except (TypeError, ValueError):
            return Response(
                {"detail": "Parámetros year y month inválidos."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        occurrences = get_rule_occurrences_for_month(rule, year, month)
        if not occurrences:
            return Response(
                {"detail": "Esta regla no tiene ocurrencias programadas en el mes seleccionado."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        requested_period = request.data.get("period")
        if requested_period:
            target = next((o for o in occurrences if o["period"] == requested_period), None)
            if target is None:
                return Response(
                    {"detail": "El periodo especificado no corresponde a esta regla."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            existing_periods = set(
                Transaction.objects.filter(owner=request.user, recurring_rule=rule).values_list(
                    "period", flat=True
                )
            )
            target = next((o for o in occurrences if o["period"] not in existing_periods), None)
            if target is None:
                return Response(
                    {"detail": "Todas las ocurrencias de este mes ya fueron registradas."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if Transaction.objects.filter(
            owner=request.user, recurring_rule=rule, period=target["period"]
        ).exists():
            return Response(
                {"detail": "Este periodo ya fue registrado."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        tx_date = today if (today.year == year and today.month == month) else target["due_date"]
        if is_month_closed(request.user, tx_date.year, tx_date.month):
            return Response(
                {
                    "detail": (
                        f"El mes {MONTH_NAMES_ES[tx_date.month]} {tx_date.year} está cerrado. "
                        "Reábrelo en Caja de Ahorros para registrar este movimiento."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        op_id = uuid.uuid4()

        with db_transaction.atomic():
            tx = Transaction.objects.create(
                owner=request.user,
                kind=(
                    Transaction.Kind.EXPENSE
                    if rule.kind == RecurringRule.Kind.EXPENSE
                    else Transaction.Kind.INCOME
                ),
                amount=rule.amount,
                date=tx_date,
                income_cadence=(
                    Transaction.IncomeCadence.WEEKLY
                    if rule.kind == RecurringRule.Kind.INCOME
                    and rule.frequency == RecurringRule.Frequency.WEEKLY
                    else Transaction.IncomeCadence.MONTHLY
                    if rule.kind == RecurringRule.Kind.INCOME
                    else ""
                ),
                account=rule.account,
                category=rule.category,
                recurring_rule=rule,
                period=target["period"],
                operation_id=op_id,
                description=rule.name,
            )

        alerts = evaluate_transaction_alerts(
            request.user, tx, currency=_user_currency(request.user), is_update=False
        )
        return Response(
            {
                "transaction": TransactionSerializer(tx, context={"request": request}).data,
                "operation_id": str(op_id),
                "alerts": alerts,
            },
            status=status.HTTP_201_CREATED,
        )


class SavingsGoalViewSet(viewsets.ModelViewSet):
    serializer_class = SavingsGoalSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return SavingsGoal.objects.filter(owner=self.request.user)

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        goals = compute_goals_progress(self.request.user)
        ctx["goals_map"] = {g["id"]: g for g in goals}
        return ctx

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


class TransactionViewSet(viewsets.ModelViewSet):
    serializer_class = TransactionSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = Transaction.objects.filter(owner=self.request.user).select_related(
            "account", "to_account", "category", "goal", "recurring_rule"
        )
        params = self.request.query_params

        kind = params.get("kind")
        if kind:
            qs = qs.filter(kind=kind)

        account_id = params.get("account")
        if account_id and account_id.isdigit():
            qs = qs.filter(account_id=int(account_id))

        category_id = params.get("category")
        if category_id and category_id.isdigit():
            qs = qs.filter(category_id=int(category_id))

        year = params.get("year")
        month = params.get("month")
        if year and year.isdigit():
            qs = qs.filter(date__year=int(year))
        if month and month.isdigit():
            qs = qs.filter(date__month=int(month))

        search = params.get("q", "").strip()
        if search:
            qs = qs.filter(description__icontains=search)

        needs_review = params.get("needs_review")
        if needs_review is not None:
            if needs_review.lower() in {"true", "1", "yes"}:
                qs = qs.filter(needs_review=True)
            elif needs_review.lower() in {"false", "0", "no"}:
                qs = qs.filter(needs_review=False)

        return qs

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        auto_save_pct = serializer.validated_data.pop("auto_save_pct", 0)
        auto_save_goal = serializer.validated_data.pop("auto_save_goal", None)
        op_id = uuid.uuid4()
        auto_saved_amount = ZERO

        with db_transaction.atomic():
            tx = serializer.save(owner=request.user, operation_id=op_id)
            if tx.kind == Transaction.Kind.INCOME and auto_save_pct > 0:
                save_amount = (
                    tx.amount * Decimal(auto_save_pct) / Decimal("100")
                ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                if save_amount > ZERO:
                    auto_saved_amount = save_amount
                    Transaction.objects.create(
                        owner=request.user,
                        kind=Transaction.Kind.SAVINGS_IN,
                        amount=save_amount,
                        date=tx.date,
                        account=tx.account,
                        goal=auto_save_goal,
                        operation_id=op_id,
                        description=f"Ahorro automático ({auto_save_pct}%) · {tx.description or 'Ingreso'}",
                    )
            recalculate_savings_cascade(request.user)

        alerts = evaluate_transaction_alerts(
            request.user,
            tx,
            currency=_user_currency(request.user),
            is_update=False,
            auto_saved_amount=auto_saved_amount,
        )
        return Response(
            {
                "transaction": self.get_serializer(tx).data,
                "operation_id": str(op_id),
                "auto_saved_amount": str(auto_saved_amount),
                "alerts": alerts,
            },
            status=status.HTTP_201_CREATED,
        )

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        serializer.validated_data.pop("auto_save_pct", None)
        serializer.validated_data.pop("auto_save_goal", None)
        tx = serializer.save()
        recalculate_savings_cascade(request.user)
        alerts = evaluate_transaction_alerts(
            request.user, tx, currency=_user_currency(request.user), is_update=True
        )
        return Response(
            {
                "transaction": self.get_serializer(tx).data,
                "operation_id": str(tx.operation_id),
                "alerts": alerts,
            },
            status=status.HTTP_200_OK,
        )

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if is_month_closed(request.user, instance.date.year, instance.date.month):
            return Response(
                {
                    "detail": (
                        f"El mes {MONTH_NAMES_ES[instance.date.month]} {instance.date.year} está cerrado. "
                        "Reábrelo en Caja de Ahorros para eliminar movimientos."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        self.perform_destroy(instance)
        recalculate_savings_cascade(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class OperationUndoView(APIView):
    """
    DELETE /api/v1/operations/{operation_id}/
    Revierte atómicamente todos los movimientos de una operación (ej. ingreso + ahorro automático).
    """

    permission_classes = [IsAuthenticated]

    def delete(self, request, operation_id):
        qs = Transaction.objects.filter(owner=request.user, operation_id=operation_id)
        txs = list(qs)
        if not txs:
            return Response(
                {"detail": "Operación no encontrada."},
                status=status.HTTP_404_NOT_FOUND,
            )
        for tx in txs:
            if is_month_closed(request.user, tx.date.year, tx.date.month):
                return Response(
                    {
                        "detail": (
                            f"El mes {MONTH_NAMES_ES[tx.date.month]} {tx.date.year} está cerrado. "
                            "Reábrelo para deshacer esta operación."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
        with db_transaction.atomic():
            qs.delete()
            recalculate_savings_cascade(request.user)
        return Response(
            {
                "reverted_count": len(txs),
                "detail": "Operación revertida correctamente.",
            },
            status=status.HTTP_200_OK,
        )


# ---------------------------------------------------------------------------
# Phase 3: Savings Vault Overview, Transfer, Close Month & Reopen Month
# ---------------------------------------------------------------------------

class SavingsOverviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        try:
            year, month = _parse_year_month(request)
        except ValueError:
            return Response(
                {"detail": "Parámetros year y month inválidos."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(build_savings_overview_payload(request.user, year, month))


class SavingsTransferView(APIView):
    """
    POST /api/v1/savings/transfer/
    Aportar (direction='in') o retirar (direction='out') de la Caja de Ahorros.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        direction = request.data.get("direction", "in")
        if direction not in {"in", "out"}:
            return Response(
                {"detail": "direction debe ser 'in' o 'out'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        payload = {
            "kind": Transaction.Kind.SAVINGS_IN if direction == "in" else Transaction.Kind.SAVINGS_OUT,
            "amount": request.data.get("amount"),
            "date": request.data.get("date", timezone.localdate().isoformat()),
            "account": request.data.get("account"),
            "goal": request.data.get("goal") or None,
            "description": request.data.get("description")
            or ("Aporte a Caja de Ahorros" if direction == "in" else "Retiro de Caja de Ahorros"),
        }

        serializer = TransactionSerializer(data=payload, context={"request": request})
        serializer.is_valid(raise_exception=True)
        serializer.validated_data.pop("auto_save_pct", None)
        serializer.validated_data.pop("auto_save_goal", None)

        op_id = uuid.uuid4()
        with db_transaction.atomic():
            tx = serializer.save(owner=request.user, operation_id=op_id)
            recalculate_savings_cascade(request.user)

        alerts = evaluate_transaction_alerts(
            request.user, tx, currency=_user_currency(request.user), is_update=False
        )
        return Response(
            {
                "transaction": TransactionSerializer(tx, context={"request": request}).data,
                "operation_id": str(op_id),
                "alerts": alerts,
            },
            status=status.HTTP_201_CREATED,
        )


class CloseMonthSavingsView(APIView):
    """
    POST /api/v1/savings/close-month/
    Cierra un mes, aporta opcionalmente el excedente (sugerido o ajustado),
    bloquea el mes y recalcula en cascada ese mes y los siguientes sin duplicar ahorro.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        today = timezone.localdate()
        try:
            year = int(request.data.get("year", today.year))
            month = int(request.data.get("month", today.month))
            if not (1 <= month <= 12) or not (2000 <= year <= 2100):
                raise ValueError
        except (TypeError, ValueError):
            return Response(
                {"detail": "Parámetros year y month inválidos."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        existing = MonthlySavingsSnapshot.objects.filter(
            owner=request.user, year=year, month=month
        ).first()
        if existing and existing.is_closed:
            return Response(
                {"detail": "Este mes ya está cerrado. Reábrelo primero si deseas modificarlo."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        metrics = compute_month_savings_metrics(request.user, year, month)
        raw_deposit = request.data.get("deposit_amount")
        if raw_deposit is None or raw_deposit == "":
            deposit_amount = metrics["suggested_surplus"]
        else:
            try:
                deposit_amount = Decimal(str(raw_deposit)).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                )
            except (InvalidOperation, ValueError):
                return Response(
                    {"detail": "Monto de aporte al cierre inválido."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if deposit_amount < ZERO:
            return Response(
                {"detail": "El monto a aportar al cerrar no puede ser negativo."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        account = None
        goal = None
        if deposit_amount > ZERO:
            account_id = request.data.get("account")
            if account_id:
                account = Account.objects.filter(
                    owner=request.user, id=account_id
                ).exclude(account_type=Account.AccountType.CARD).first()
            else:
                account = (
                    Account.objects.filter(owner=request.user)
                    .exclude(account_type=Account.AccountType.CARD)
                    .first()
                )
            if account is None:
                return Response(
                    {"detail": "Necesitas al menos una cuenta operativa para registrar el aporte de cierre."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            goal_id = request.data.get("goal")
            if goal_id:
                goal = SavingsGoal.objects.filter(owner=request.user, id=goal_id).first()
                if goal is None:
                    return Response(
                        {"detail": "La meta seleccionada no pertenece a tu usuario."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

        last_day = calendar.monthrange(year, month)[1]
        close_date = today if (today.year == year and today.month == month) else date(year, month, last_day)

        with db_transaction.atomic():
            closing_tx = None
            if deposit_amount > ZERO and account is not None:
                closing_tx = Transaction.objects.create(
                    owner=request.user,
                    kind=Transaction.Kind.SAVINGS_IN,
                    amount=deposit_amount,
                    date=close_date,
                    account=account,
                    goal=goal,
                    description=f"Cierre de ahorro · {MONTH_NAMES_ES[month]} {year}",
                )

            snap, _ = MonthlySavingsSnapshot.objects.get_or_create(
                owner=request.user, year=year, month=month
            )
            snap.is_closed = True
            snap.closed_at = timezone.now()
            snap.closing_transaction = closing_tx
            snap.save(update_fields=["is_closed", "closed_at", "closing_transaction", "updated_at"])

            recalculate_savings_cascade(request.user)

        currency = _user_currency(request.user)
        overview = build_savings_overview_payload(request.user, year, month)
        alerts = [
            {
                "level": "info",
                "code": "month_closed",
                "title": f"Mes cerrado · {MONTH_NAMES_ES[month]} {year}",
                "message": (
                    f"Acumulado total en Caja de Ahorros: "
                    f"{format_currency_simple(Decimal(overview['cumulative_savings']), currency)}."
                ),
            }
        ]

        # Also check Disponible Real health after closing deposit
        fin_snap = compute_financial_snapshot(request.user, year=year, month=month)
        min_thresh = get_min_available_threshold(request.user)
        if fin_snap["disponible_real"] < ZERO:
            alerts.append(
                {
                    "level": "danger",
                    "code": "negative_disponible_real",
                    "title": "Disponible Real negativo",
                    "message": (
                        f"Tu Disponible Real cayó a "
                        f"{format_currency_simple(fin_snap['disponible_real'], currency)}."
                    ),
                }
            )
        elif min_thresh > ZERO and fin_snap["disponible_real"] < min_thresh:
            alerts.append(
                {
                    "level": "warning",
                    "code": "low_disponible_real",
                    "title": "Disponible Real bajo",
                    "message": (
                        f"Tu Disponible Real ({format_currency_simple(fin_snap['disponible_real'], currency)}) "
                        f"está por debajo de tu mínimo."
                    ),
                }
            )

        return Response({"overview": overview, "alerts": alerts}, status=status.HTTP_200_OK)


class ReopenMonthSavingsView(APIView):
    """
    POST /api/v1/savings/reopen-month/
    Reabre un mes cerrado para permitir ediciones. Por defecto revierte el movimiento
    de aporte creado al cierre (sin tocar aportes manuales del mes) para que al volver
    a cerrar nunca se duplique el ahorro, y recalcula en cascada los meses siguientes.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        today = timezone.localdate()
        try:
            year = int(request.data.get("year", today.year))
            month = int(request.data.get("month", today.month))
        except (TypeError, ValueError):
            return Response(
                {"detail": "Parámetros year y month inválidos."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        snap = MonthlySavingsSnapshot.objects.filter(
            owner=request.user, year=year, month=month, is_closed=True
        ).first()
        if snap is None:
            return Response(
                {"detail": "Este mes no está cerrado."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        revert_closing = request.data.get("revert_closing_deposit", True)

        with db_transaction.atomic():
            closing_tx = snap.closing_transaction
            snap.is_closed = False
            snap.closed_at = None
            snap.closing_transaction = None
            snap.save(update_fields=["is_closed", "closed_at", "closing_transaction", "updated_at"])

            if revert_closing and closing_tx is not None:
                closing_tx.delete()

            recalculate_savings_cascade(request.user)

        overview = build_savings_overview_payload(request.user, year, month)
        alerts = [
            {
                "level": "info",
                "code": "month_reopened",
                "title": f"Mes reabierto · {MONTH_NAMES_ES[month]} {year}",
                "message": "Ya puedes editar movimientos y volver a cerrar sin duplicar ahorros.",
            }
        ]
        return Response({"overview": overview, "alerts": alerts}, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# Phase 4: Natural Parse, Ant-Expense Analytics, Safe CSV & JSON Backup
# ---------------------------------------------------------------------------

class TransactionParseView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        text = str(request.data.get("text", "")).strip()
        if not text:
            return Response(
                {"detail": "Escribe un movimiento para analizar (ej. 'almuerzo 22k nequi')."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        preview = parse_natural_transaction(request.user, text)
        return Response(preview, status=status.HTTP_200_OK)


class AnalyticsLeaksView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        try:
            year, month = _parse_year_month(request)
        except ValueError:
            return Response(
                {"detail": "Parámetros year y month inválidos."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        threshold_param = request.query_params.get("threshold")
        threshold_override = None
        if threshold_param:
            try:
                threshold_override = Decimal(threshold_param)
                if threshold_override <= ZERO:
                    raise ValueError
            except (InvalidOperation, ValueError):
                return Response(
                    {"detail": "Parámetro threshold inválido."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        data = compute_analytics_leaks(request.user, year, month, threshold_override)
        return Response(data, status=status.HTTP_200_OK)


class ExportCsvView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        year_param = request.query_params.get("year")
        month_param = request.query_params.get("month")
        year = int(year_param) if (year_param and year_param.isdigit()) else None
        month = int(month_param) if (month_param and month_param.isdigit()) else None

        csv_content = build_csv_export(request.user, year=year, month=month)
        filename = (
            f"pulso_movimientos_{year}_{month:02d}.csv"
            if (year and month)
            else "pulso_movimientos.csv"
        )
        response = HttpResponse(csv_content, content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response


class BackupJsonView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        data = export_user_backup_json(request.user)
        return Response(data, status=status.HTTP_200_OK)

    def post(self, request):
        result = restore_user_backup_json(request.user, request.data)
        alerts = [
            {
                "level": "success",
                "code": "backup_restored",
                "title": "Respaldo restaurado",
                "message": (
                    f"Se restauraron {result['restored']['accounts']} cuentas, "
                    f"{result['restored']['transactions']} movimientos y "
                    f"{result['restored']['snapshots']} cierres mensuales."
                ),
            }
        ]
        return Response({**result, "alerts": alerts}, status=status.HTTP_200_OK)


class DashboardView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        try:
            year, month = _parse_year_month(request)
        except ValueError:
            return Response(
                {"detail": "Parámetros year y month inválidos."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        payload = build_dashboard_payload(request.user, year, month)
        return Response(payload)
