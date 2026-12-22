from decimal import Decimal

from rest_framework import serializers

from .models import Account, Category, CategoryBudget, RecurringRule, SavingsGoal, Transaction
from .services import (
    MONTH_NAMES_ES,
    compute_cumulative_savings,
    compute_total_assigned_to_goals,
    is_month_closed,
)

ALLOWED_COLORS = {"brand", "income", "vault", "danger", "warning", "info", "muted"}


class AccountSerializer(serializers.ModelSerializer):
    current_balance = serializers.SerializerMethodField()

    class Meta:
        model = Account
        fields = (
            "id",
            "name",
            "account_type",
            "initial_balance",
            "current_balance",
            "credit_limit",
            "cutoff_day",
            "payment_day",
            "icon",
            "color",
            "created_at",
        )
        read_only_fields = ("id", "current_balance", "created_at")

    def get_current_balance(self, obj: Account) -> str:
        balances = self.context.get("balances")
        if balances is not None and obj.id in balances:
            return str(balances[obj.id])
        return str(obj.initial_balance)

    def validate_color(self, value: str) -> str:
        if value not in ALLOWED_COLORS:
            raise serializers.ValidationError("Color semántico inválido.")
        return value

    def validate(self, attrs):
        account_type = attrs.get(
            "account_type",
            getattr(self.instance, "account_type", Account.AccountType.CASH),
        )
        if account_type != Account.AccountType.CARD:
            attrs["credit_limit"] = None
            attrs["cutoff_day"] = None
            attrs["payment_day"] = None
        return attrs


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ("id", "name", "kind", "alert_threshold_pct", "icon", "color", "created_at")
        read_only_fields = ("id", "created_at")

    def validate_color(self, value: str) -> str:
        if value not in ALLOWED_COLORS:
            raise serializers.ValidationError("Color semántico inválido.")
        return value


class CategoryBudgetSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    category_icon = serializers.CharField(source="category.icon", read_only=True)
    category_color = serializers.CharField(source="category.color", read_only=True)
    threshold_pct = serializers.IntegerField(source="category.alert_threshold_pct", read_only=True)

    class Meta:
        model = CategoryBudget
        fields = (
            "id",
            "category",
            "category_name",
            "category_icon",
            "category_color",
            "threshold_pct",
            "year",
            "month",
            "amount",
            "created_at",
        )
        read_only_fields = (
            "id",
            "category_name",
            "category_icon",
            "category_color",
            "threshold_pct",
            "created_at",
        )

    def validate(self, attrs):
        user = self.context["request"].user
        category = attrs.get("category", getattr(self.instance, "category", None))
        year = attrs.get("year", getattr(self.instance, "year", None))
        month = attrs.get("month", getattr(self.instance, "month", None))

        if category is None or category.owner_id != user.id:
            raise serializers.ValidationError({"category": "La categoría no pertenece a tu usuario."})
        if category.kind != Category.Kind.EXPENSE:
            raise serializers.ValidationError(
                {"category": "Los presupuestos aplican solo a categorías de gasto."}
            )

        dup_qs = CategoryBudget.objects.filter(
            owner=user, category=category, year=year, month=month
        )
        if self.instance:
            dup_qs = dup_qs.exclude(id=self.instance.id)
        if dup_qs.exists():
            raise serializers.ValidationError(
                {"category": "Ya existe un presupuesto para esta categoría en ese mes."}
            )

        return attrs


class RecurringRuleSerializer(serializers.ModelSerializer):
    account_name = serializers.CharField(source="account.name", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)
    category_icon = serializers.CharField(source="category.icon", read_only=True, default=None)

    class Meta:
        model = RecurringRule
        fields = (
            "id",
            "name",
            "kind",
            "amount",
            "frequency",
            "start_date",
            "due_day",
            "account",
            "account_name",
            "category",
            "category_name",
            "category_icon",
            "active",
            "created_at",
        )
        read_only_fields = ("id", "account_name", "category_name", "category_icon", "created_at")

    def validate(self, attrs):
        user = self.context["request"].user
        account = attrs.get("account", getattr(self.instance, "account", None))
        category = attrs.get("category", getattr(self.instance, "category", None))
        kind = attrs.get("kind", getattr(self.instance, "kind", RecurringRule.Kind.EXPENSE))

        if account is None or account.owner_id != user.id:
            raise serializers.ValidationError({"account": "La cuenta no pertenece a tu usuario."})
        if category is not None:
            if category.owner_id != user.id:
                raise serializers.ValidationError({"category": "La categoría no pertenece a tu usuario."})
            if category.kind != kind:
                raise serializers.ValidationError(
                    {"category": "La categoría debe coincidir con el tipo de regla (gasto o ingreso)."}
                )
        return attrs


class SavingsGoalSerializer(serializers.ModelSerializer):
    current_amount = serializers.SerializerMethodField()
    remaining_amount = serializers.SerializerMethodField()
    progress_pct = serializers.SerializerMethodField()

    class Meta:
        model = SavingsGoal
        fields = (
            "id",
            "name",
            "icon",
            "color",
            "target_amount",
            "current_amount",
            "remaining_amount",
            "progress_pct",
            "target_date",
            "created_at",
        )
        read_only_fields = ("id", "current_amount", "remaining_amount", "progress_pct", "created_at")

    def _goal_info(self, obj: SavingsGoal) -> dict | None:
        goals_map = self.context.get("goals_map")
        if goals_map and obj.id in goals_map:
            return goals_map[obj.id]
        return None

    def get_current_amount(self, obj: SavingsGoal) -> str:
        info = self._goal_info(obj)
        return info["current_amount"] if info else "0.00"

    def get_remaining_amount(self, obj: SavingsGoal) -> str:
        info = self._goal_info(obj)
        return info["remaining_amount"] if info else str(obj.target_amount)

    def get_progress_pct(self, obj: SavingsGoal) -> str:
        info = self._goal_info(obj)
        return info["progress_pct"] if info else "0.0"

    def validate_color(self, value: str) -> str:
        if value not in ALLOWED_COLORS:
            raise serializers.ValidationError("Color semántico inválido.")
        return value


class TransactionSerializer(serializers.ModelSerializer):
    account_name = serializers.CharField(source="account.name", read_only=True)
    account_type = serializers.CharField(source="account.account_type", read_only=True)
    to_account_name = serializers.CharField(source="to_account.name", read_only=True, default=None)
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)
    category_icon = serializers.CharField(source="category.icon", read_only=True, default=None)
    category_color = serializers.CharField(source="category.color", read_only=True, default=None)
    goal_name = serializers.CharField(source="goal.name", read_only=True, default=None)

    # Write-only Phase 2 atomic auto-save fields on income creation
    auto_save_pct = serializers.IntegerField(
        min_value=0, max_value=90, required=False, default=0, write_only=True
    )
    auto_save_goal = serializers.PrimaryKeyRelatedField(
        queryset=SavingsGoal.objects.all(),
        required=False,
        allow_null=True,
        write_only=True,
    )

    class Meta:
        model = Transaction
        fields = (
            "id",
            "operation_id",
            "kind",
            "amount",
            "date",
            "income_cadence",
            "account",
            "account_name",
            "account_type",
            "to_account",
            "to_account_name",
            "category",
            "category_name",
            "category_icon",
            "category_color",
            "goal",
            "goal_name",
            "recurring_rule",
            "period",
            "description",
            "needs_review",
            "auto_save_pct",
            "auto_save_goal",
            "created_at",
        )
        read_only_fields = (
            "id",
            "operation_id",
            "account_name",
            "account_type",
            "to_account_name",
            "category_name",
            "category_icon",
            "category_color",
            "goal_name",
            "recurring_rule",
            "period",
            "created_at",
        )

    def validate(self, attrs):
        request = self.context["request"]
        user = request.user
        instance = self.instance

        kind = attrs.get("kind", getattr(instance, "kind", None))
        amount = attrs.get("amount", getattr(instance, "amount", None))
        account = attrs.get("account", getattr(instance, "account", None))
        to_account = attrs.get("to_account", getattr(instance, "to_account", None))
        category = attrs.get("category", getattr(instance, "category", None))
        goal = attrs.get("goal", getattr(instance, "goal", None))
        cadence = attrs.get("income_cadence", getattr(instance, "income_cadence", ""))
        auto_save_pct = attrs.get("auto_save_pct", 0)
        auto_save_goal = attrs.get("auto_save_goal", None)
        tx_date = attrs.get("date", getattr(instance, "date", None))

        # Phase 3: Closed month lock enforcement
        if instance is not None and is_month_closed(user, instance.date.year, instance.date.month):
            raise serializers.ValidationError(
                {
                    "date": (
                        f"El mes {MONTH_NAMES_ES[instance.date.month]} {instance.date.year} está cerrado. "
                        "Reábrelo en Caja de Ahorros para editar este movimiento."
                    )
                }
            )
        if tx_date is not None and is_month_closed(user, tx_date.year, tx_date.month):
            raise serializers.ValidationError(
                {
                    "date": (
                        f"El mes {MONTH_NAMES_ES[tx_date.month]} {tx_date.year} está cerrado. "
                        "Reábrelo en Caja de Ahorros para registrar movimientos."
                    )
                }
            )

        if account is None or account.owner_id != user.id:
            raise serializers.ValidationError({"account": "La cuenta seleccionada no pertenece a tu usuario."})

        if to_account is not None and to_account.owner_id != user.id:
            raise serializers.ValidationError({"to_account": "La cuenta destino no pertenece a tu usuario."})

        if category is not None and category.owner_id != user.id:
            raise serializers.ValidationError({"category": "La categoría seleccionada no pertenece a tu usuario."})

        if goal is not None and goal.owner_id != user.id:
            raise serializers.ValidationError({"goal": "La meta seleccionada no pertenece a tu usuario."})

        if auto_save_goal is not None and auto_save_goal.owner_id != user.id:
            raise serializers.ValidationError({"auto_save_goal": "La meta de ahorro automático no pertenece a tu usuario."})

        if amount is not None and amount <= Decimal("0.00"):
            raise serializers.ValidationError({"amount": "El monto debe ser mayor que cero."})

        if kind == Transaction.Kind.TRANSFER:
            if to_account is None:
                raise serializers.ValidationError({"to_account": "Debes seleccionar la cuenta destino."})
            if to_account.id == account.id:
                raise serializers.ValidationError({"to_account": "La cuenta destino debe ser diferente a la cuenta origen."})
            attrs["category"] = None
            attrs["goal"] = None
            attrs["income_cadence"] = ""
            attrs["auto_save_pct"] = 0
            attrs["auto_save_goal"] = None
        elif kind == Transaction.Kind.INCOME:
            attrs["to_account"] = None
            attrs["goal"] = None
            if not cadence:
                attrs["income_cadence"] = Transaction.IncomeCadence.MONTHLY
            if category is not None and category.kind != Category.Kind.INCOME:
                raise serializers.ValidationError({"category": "Selecciona una categoría de tipo ingreso."})
            if auto_save_pct > 0 and account.account_type == Account.AccountType.CARD:
                raise serializers.ValidationError(
                    {"auto_save_pct": "El ahorro automático requiere una cuenta operativa."}
                )
        elif kind == Transaction.Kind.EXPENSE:
            attrs["to_account"] = None
            attrs["goal"] = None
            attrs["income_cadence"] = ""
            attrs["auto_save_pct"] = 0
            attrs["auto_save_goal"] = None
            if category is not None and category.kind != Category.Kind.EXPENSE:
                raise serializers.ValidationError({"category": "Selecciona una categoría de tipo gasto."})
        elif kind in {Transaction.Kind.SAVINGS_IN, Transaction.Kind.SAVINGS_OUT}:
            if account.account_type == Account.AccountType.CARD:
                raise serializers.ValidationError(
                    {"account": "Los aportes o retiros de ahorro deben asociarse a una cuenta operativa, no a una tarjeta."}
                )
            attrs["to_account"] = None
            attrs["category"] = None
            attrs["income_cadence"] = ""
            attrs["auto_save_pct"] = 0
            attrs["auto_save_goal"] = None

            exclude_id = instance.id if instance else None
            current_cum = compute_cumulative_savings(user)
            if instance and instance.kind == Transaction.Kind.SAVINGS_IN:
                current_cum -= instance.amount
            elif instance and instance.kind == Transaction.Kind.SAVINGS_OUT:
                current_cum += instance.amount

            new_cum = current_cum + amount if kind == Transaction.Kind.SAVINGS_IN else current_cum - amount
            if new_cum < Decimal("0.00"):
                raise serializers.ValidationError(
                    {"amount": "No puedes retirar más dinero del ahorro acumulado disponible."}
                )

            current_assigned = compute_total_assigned_to_goals(user, exclude_tx_id=exclude_id)
            delta_goal = Decimal("0.00")
            if goal is not None:
                delta_goal = amount if kind == Transaction.Kind.SAVINGS_IN else -amount
            new_assigned = current_assigned + delta_goal
            if new_assigned > new_cum:
                raise serializers.ValidationError(
                    {"goal": "La suma asignada a metas no puede superar el ahorro acumulado."}
                )

        return attrs
