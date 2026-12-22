import calendar
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from django.db.models import Q, Sum
from django.utils import timezone

from accounts.models import DEFAULT_PREFERENCES, UserProfile

from .models import (
    Account,
    CategoryBudget,
    MonthlySavingsSnapshot,
    RecurringRule,
    SavingsGoal,
    Transaction,
)

ZERO = Decimal("0.00")
Q2 = Decimal("0.01")
Q1 = Decimal("0.1")

MONTH_NAMES_ES = [
    "",
    "Ene",
    "Feb",
    "Mar",
    "Abr",
    "May",
    "Jun",
    "Jul",
    "Ago",
    "Sep",
    "Oct",
    "Nov",
    "Dic",
]


def _q2(value: Decimal) -> Decimal:
    return value.quantize(Q2, rounding=ROUND_HALF_UP)


def _q1(value: Decimal) -> Decimal:
    return value.quantize(Q1, rounding=ROUND_HALF_UP)


def get_user_preferences(user) -> dict:
    profile, _ = UserProfile.objects.get_or_create(user=user)
    merged = dict(DEFAULT_PREFERENCES)
    merged.update(profile.preferences or {})
    return merged


def get_min_available_threshold(user) -> Decimal:
    prefs = get_user_preferences(user)
    try:
        return _q2(Decimal(str(prefs.get("min_available_threshold", "0.00"))))
    except (InvalidOperation, ValueError):
        return ZERO


def format_currency_simple(amount: Decimal, currency: str = "COP") -> str:
    sign = "-" if amount < 0 else ""
    abs_val = abs(amount)
    if currency in {"COP", "CLP", "ARS"}:
        formatted = f"{abs_val:,.0f}".replace(",", ".")
    else:
        formatted = f"{abs_val:,.2f}"
    return f"{sign}${formatted} {currency}"


def compute_account_balances(user) -> dict[int, Decimal]:
    """
    Calcula el saldo actual de cada cuenta del usuario en Decimal exacto.
    - Cuentas operativas (cash, bank, wallet):
        initial_balance + income - expense - transfer_out + transfer_in
      (savings_in y savings_out son apartados: no cambian el saldo de la cuenta)
    - Tarjetas (card): valor positivo = deuda actual:
        initial_balance + expense - transfer_in + transfer_out - income
    """
    accounts = list(Account.objects.filter(owner=user))
    balances: dict[int, Decimal] = {
        acc.id: _q2(acc.initial_balance or ZERO) for acc in accounts
    }
    acc_types: dict[int, str] = {acc.id: acc.account_type for acc in accounts}

    primary_totals = (
        Transaction.objects.filter(owner=user)
        .values("account_id", "kind")
        .annotate(total=Sum("amount"))
    )
    for row in primary_totals:
        acc_id = row["account_id"]
        if acc_id not in balances:
            continue
        kind = row["kind"]
        total = row["total"] or ZERO
        acc_type = acc_types[acc_id]

        if acc_type == Account.AccountType.CARD:
            if kind == Transaction.Kind.EXPENSE:
                balances[acc_id] += total
            elif kind == Transaction.Kind.INCOME:
                balances[acc_id] -= total
            elif kind == Transaction.Kind.TRANSFER:
                balances[acc_id] += total
        else:
            if kind == Transaction.Kind.INCOME:
                balances[acc_id] += total
            elif kind == Transaction.Kind.EXPENSE:
                balances[acc_id] -= total
            elif kind == Transaction.Kind.TRANSFER:
                balances[acc_id] -= total

    incoming_transfers = (
        Transaction.objects.filter(
            owner=user,
            kind=Transaction.Kind.TRANSFER,
            to_account__isnull=False,
        )
        .values("to_account_id")
        .annotate(total=Sum("amount"))
    )
    for row in incoming_transfers:
        to_id = row["to_account_id"]
        if to_id not in balances:
            continue
        total = row["total"] or ZERO
        if acc_types[to_id] == Account.AccountType.CARD:
            balances[to_id] -= total
        else:
            balances[to_id] += total

    return {acc_id: _q2(val) for acc_id, val in balances.items()}


def compute_cumulative_savings(user) -> Decimal:
    totals = (
        Transaction.objects.filter(
            owner=user,
            kind__in=[Transaction.Kind.SAVINGS_IN, Transaction.Kind.SAVINGS_OUT],
        )
        .values("kind")
        .annotate(total=Sum("amount"))
    )
    savings_in = ZERO
    savings_out = ZERO
    for row in totals:
        if row["kind"] == Transaction.Kind.SAVINGS_IN:
            savings_in = row["total"] or ZERO
        elif row["kind"] == Transaction.Kind.SAVINGS_OUT:
            savings_out = row["total"] or ZERO
    return _q2(savings_in - savings_out)


# ---------------------------------------------------------------------------
# Phase 2: Budgets (auto-copy previous month + 75%/100% progress status)
# ---------------------------------------------------------------------------

def ensure_month_budgets(user, year: int, month: int) -> None:
    """
    Si el usuario no tiene presupuestos definidos en (year, month),
    copia los del mes anterior más reciente que tenga presupuestos.
    """
    if CategoryBudget.objects.filter(owner=user, year=year, month=month).exists():
        return

    latest_prev = (
        CategoryBudget.objects.filter(owner=user)
        .filter(Q(year__lt=year) | Q(year=year, month__lt=month))
        .order_by("-year", "-month")
        .values("year", "month")
        .first()
    )
    if not latest_prev:
        return

    prev_budgets = list(
        CategoryBudget.objects.filter(
            owner=user,
            year=latest_prev["year"],
            month=latest_prev["month"],
        )
    )
    if prev_budgets:
        CategoryBudget.objects.bulk_create(
            [
                CategoryBudget(
                    owner=user,
                    category_id=b.category_id,
                    year=year,
                    month=month,
                    amount=b.amount,
                )
                for b in prev_budgets
            ],
            ignore_conflicts=True,
        )


def compute_budgets_summary(user, year: int, month: int) -> list[dict]:
    ensure_month_budgets(user, year, month)
    budgets = list(
        CategoryBudget.objects.filter(owner=user, year=year, month=month)
        .select_related("category")
        .order_by("category__name")
    )
    if not budgets:
        return []

    days_in_month = calendar.monthrange(year, month)[1]
    start_date = date(year, month, 1)
    end_date = date(year, month, days_in_month)

    spent_rows = (
        Transaction.objects.filter(
            owner=user,
            kind=Transaction.Kind.EXPENSE,
            date__gte=start_date,
            date__lte=end_date,
            category__isnull=False,
        )
        .values("category_id")
        .annotate(total=Sum("amount"))
    )
    spent_by_cat: dict[int, Decimal] = {
        row["category_id"]: _q2(row["total"] or ZERO) for row in spent_rows
    }

    result = []
    for b in budgets:
        limit = _q2(b.amount)
        spent = spent_by_cat.get(b.category_id, ZERO)
        remaining = _q2(max(limit - spent, ZERO))
        overspent = _q2(max(spent - limit, ZERO))
        pct = _q1((spent / limit) * Decimal("100")) if limit > ZERO else Decimal("0.0")
        threshold = b.category.alert_threshold_pct

        if pct >= Decimal("100.0"):
            status_level = "danger"
        elif pct >= Decimal(threshold):
            status_level = "warning"
        else:
            status_level = "normal"

        result.append(
            {
                "id": b.id,
                "category": b.category_id,
                "category_name": b.category.name,
                "category_icon": b.category.icon,
                "category_color": b.category.color,
                "year": b.year,
                "month": b.month,
                "amount": str(limit),
                "spent": str(spent),
                "remaining": str(remaining),
                "overspent": str(overspent),
                "progress_pct": str(pct),
                "threshold_pct": threshold,
                "status": status_level,
            }
        )
    return result


# ---------------------------------------------------------------------------
# Phase 2: Recurring Rules & Pending Fixed Expenses
# ---------------------------------------------------------------------------

def get_rule_occurrences_for_month(rule: RecurringRule, year: int, month: int) -> list[dict]:
    """
    Calcula las ocurrencias esperadas de una regla recurrente dentro de (year, month)
    que sean >= rule.start_date.
    """
    last_day = calendar.monthrange(year, month)[1]
    month_start = date(year, month, 1)
    month_end = date(year, month, last_day)

    if rule.start_date > month_end:
        return []

    occurrences: list[dict] = []

    if rule.frequency == RecurringRule.Frequency.MONTHLY:
        due = date(year, month, min(rule.due_day, last_day))
        if due >= rule.start_date:
            occurrences.append(
                {
                    "period": f"{year:04d}-{month:02d}",
                    "due_date": due,
                }
            )
    elif rule.frequency == RecurringRule.Frequency.BIWEEKLY:
        d1 = date(year, month, min(rule.due_day, 15))
        d2 = date(year, month, min(d1.day + 15, last_day))
        if d1 >= rule.start_date:
            occurrences.append(
                {
                    "period": f"{year:04d}-{month:02d}-Q1",
                    "due_date": d1,
                }
            )
        if d2 >= rule.start_date and d2 != d1:
            occurrences.append(
                {
                    "period": f"{year:04d}-{month:02d}-Q2",
                    "due_date": d2,
                }
            )
    elif rule.frequency == RecurringRule.Frequency.WEEKLY:
        # Advance from start_date in 7-day steps into [month_start, month_end]
        if rule.start_date >= month_start:
            cur = rule.start_date
        else:
            delta_days = (month_start - rule.start_date).days
            steps = (delta_days + 6) // 7
            cur = rule.start_date + timedelta(days=steps * 7)
        idx = 1
        while cur <= month_end:
            occurrences.append(
                {
                    "period": f"{year:04d}-{month:02d}-W{idx}",
                    "due_date": cur,
                }
            )
            cur += timedelta(days=7)
            idx += 1

    return occurrences


def compute_recurring_month_status(user, year: int, month: int) -> dict:
    rules = list(
        RecurringRule.objects.filter(owner=user)
        .select_related("account", "category")
        .order_by("kind", "due_day", "name")
    )
    prefix = f"{year:04d}-{month:02d}"
    paid_txs = (
        Transaction.objects.filter(
            owner=user,
            recurring_rule__isnull=False,
            period__startswith=prefix,
        )
        .values("recurring_rule_id", "period", "id", "date", "amount")
    )
    paid_map: dict[tuple[int, str], dict] = {
        (row["recurring_rule_id"], row["period"]): row for row in paid_txs
    }

    items = []
    pending_expense_total = ZERO
    paid_expense_total = ZERO
    pending_expense_count = 0

    for rule in rules:
        raw_occ = get_rule_occurrences_for_month(rule, year, month) if rule.active else []
        occ_list = []
        for occ in raw_occ:
            key = (rule.id, occ["period"])
            tx_info = paid_map.get(key)
            is_paid = tx_info is not None
            if rule.active and rule.kind == RecurringRule.Kind.EXPENSE:
                if is_paid:
                    paid_expense_total += rule.amount
                else:
                    pending_expense_total += rule.amount
                    pending_expense_count += 1
            occ_list.append(
                {
                    "period": occ["period"],
                    "due_date": occ["due_date"].isoformat(),
                    "is_paid": is_paid,
                    "transaction_id": tx_info["id"] if tx_info else None,
                }
            )

        items.append(
            {
                "id": rule.id,
                "name": rule.name,
                "kind": rule.kind,
                "amount": str(_q2(rule.amount)),
                "frequency": rule.frequency,
                "start_date": rule.start_date.isoformat(),
                "due_day": rule.due_day,
                "account": rule.account_id,
                "account_name": rule.account.name,
                "category": rule.category_id,
                "category_name": rule.category.name if rule.category else None,
                "category_icon": rule.category.icon if rule.category else None,
                "active": rule.active,
                "occurrences": occ_list,
            }
        )

    return {
        "rules": items,
        "pending_fixed_expenses": _q2(pending_expense_total),
        "paid_fixed_expenses": _q2(paid_expense_total),
        "pending_fixed_count": pending_expense_count,
    }


def compute_financial_snapshot(user, year: int | None = None, month: int | None = None) -> dict:
    """
    Disponible Real (Plan v2 §4.C):
      saldo en efectivo, bancos y billeteras
      − deuda de tarjetas
      − fijos pendientes del mes
      − ahorro acumulado
    """
    today = timezone.localdate()
    ref_year = year if year is not None else today.year
    ref_month = month if month is not None else today.month

    accounts = list(Account.objects.filter(owner=user))
    balances = compute_account_balances(user)

    operational_total = ZERO
    card_debt_total = ZERO
    for acc in accounts:
        val = balances.get(acc.id, ZERO)
        if acc.account_type == Account.AccountType.CARD:
            card_debt_total += val
        else:
            operational_total += val

    recurring_status = compute_recurring_month_status(user, ref_year, ref_month)
    pending_fixed = recurring_status["pending_fixed_expenses"]
    cumulative_savings = compute_cumulative_savings(user)

    disponible_real = _q2(
        operational_total - card_debt_total - pending_fixed - cumulative_savings
    )

    return {
        "balances": balances,
        "operational_total": _q2(operational_total),
        "card_debt_total": _q2(card_debt_total),
        "pending_fixed_expenses": pending_fixed,
        "pending_fixed_count": recurring_status["pending_fixed_count"],
        "cumulative_savings": cumulative_savings,
        "disponible_real": disponible_real,
    }


def compute_goals_progress(user) -> list[dict]:
    goals = list(SavingsGoal.objects.filter(owner=user))
    if not goals:
        return []

    tx_totals = (
        Transaction.objects.filter(
            owner=user,
            goal__isnull=False,
            kind__in=[Transaction.Kind.SAVINGS_IN, Transaction.Kind.SAVINGS_OUT],
        )
        .values("goal_id", "kind")
        .annotate(total=Sum("amount"))
    )
    goal_net: dict[int, Decimal] = {g.id: ZERO for g in goals}
    for row in tx_totals:
        gid = row["goal_id"]
        if gid not in goal_net:
            continue
        if row["kind"] == Transaction.Kind.SAVINGS_IN:
            goal_net[gid] += row["total"] or ZERO
        else:
            goal_net[gid] -= row["total"] or ZERO

    result = []
    for goal in goals:
        current = _q2(goal_net.get(goal.id, ZERO))
        target = _q2(goal.target_amount)
        pct = _q1((current / target) * Decimal("100")) if target > ZERO else Decimal("0.0")
        remaining = _q2(max(target - current, ZERO))
        result.append(
            {
                "id": goal.id,
                "name": goal.name,
                "icon": goal.icon,
                "color": goal.color,
                "target_amount": str(target),
                "current_amount": str(current),
                "remaining_amount": str(remaining),
                "progress_pct": str(pct),
                "target_date": goal.target_date.isoformat() if goal.target_date else None,
            }
        )
    return result


def compute_total_assigned_to_goals(user, exclude_tx_id: int | None = None) -> Decimal:
    qs = Transaction.objects.filter(
        owner=user,
        goal__isnull=False,
        kind__in=[Transaction.Kind.SAVINGS_IN, Transaction.Kind.SAVINGS_OUT],
    )
    if exclude_tx_id is not None:
        qs = qs.exclude(id=exclude_tx_id)

    totals = qs.values("kind").annotate(total=Sum("amount"))
    s_in = ZERO
    s_out = ZERO
    for row in totals:
        if row["kind"] == Transaction.Kind.SAVINGS_IN:
            s_in = row["total"] or ZERO
        else:
            s_out = row["total"] or ZERO
    return _q2(s_in - s_out)


def _period_totals(user, start_date: date, end_date: date) -> dict:
    totals = (
        Transaction.objects.filter(
            owner=user,
            date__gte=start_date,
            date__lte=end_date,
            kind__in=[Transaction.Kind.INCOME, Transaction.Kind.EXPENSE],
        )
        .values("kind")
        .annotate(total=Sum("amount"))
    )
    income = ZERO
    expense = ZERO
    for row in totals:
        if row["kind"] == Transaction.Kind.INCOME:
            income = row["total"] or ZERO
        elif row["kind"] == Transaction.Kind.EXPENSE:
            expense = row["total"] or ZERO
    return {
        "income": str(_q2(income)),
        "expense": str(_q2(expense)),
        "net": str(_q2(income - expense)),
    }


def compute_monthly_summary_series(user, year: int, month: int, months: int = 6) -> list[dict]:
    periods: list[tuple[int, int]] = []
    cur_y, cur_m = year, month
    for _ in range(months):
        periods.append((cur_y, cur_m))
        cur_m -= 1
        if cur_m == 0:
            cur_m = 12
            cur_y -= 1
    periods.reverse()

    first_y, first_m = periods[0]
    last_y, last_m = periods[-1]
    start_date = date(first_y, first_m, 1)
    end_date = date(last_y, last_m, calendar.monthrange(last_y, last_m)[1])

    txs = Transaction.objects.filter(
        owner=user,
        date__gte=start_date,
        date__lte=end_date,
        kind__in=[
            Transaction.Kind.INCOME,
            Transaction.Kind.EXPENSE,
            Transaction.Kind.SAVINGS_IN,
            Transaction.Kind.SAVINGS_OUT,
        ],
    ).only("date", "kind", "amount")

    buckets: dict[tuple[int, int], dict[str, Decimal]] = {
        p: {"income": ZERO, "expense": ZERO, "savings_in": ZERO, "savings_out": ZERO}
        for p in periods
    }
    for tx in txs:
        key = (tx.date.year, tx.date.month)
        if key in buckets:
            buckets[key][tx.kind] += tx.amount

    series = []
    for y, m in periods:
        b = buckets[(y, m)]
        inc = _q2(b["income"])
        exp = _q2(b["expense"])
        net_flow = _q2(inc - exp)
        apartado = _q2(b["savings_in"] - b["savings_out"])
        if inc > ZERO:
            savings_rate = str(_q1((net_flow / inc) * Decimal("100")))
        else:
            savings_rate = None
        series.append(
            {
                "year": y,
                "month": m,
                "label": f"{MONTH_NAMES_ES[m]} {y}",
                "income": str(inc),
                "expense": str(exp),
                "net_flow": str(net_flow),
                "savings_apartado": str(apartado),
                "savings_rate_pct": savings_rate,
            }
        )
    return series


def build_dashboard_payload(user, year: int, month: int) -> dict:
    today = timezone.localdate()
    week_start = today - timedelta(days=today.weekday())
    week_end = week_start + timedelta(days=6)

    days_in_month = calendar.monthrange(year, month)[1]
    month_start = date(year, month, 1)
    month_end = date(year, month, days_in_month)

    snapshot = compute_financial_snapshot(user, year=year, month=month)

    if year == today.year and month == today.month:
        remaining_days = max(days_in_month - today.day + 1, 1)
    else:
        remaining_days = days_in_month
    daily_pace = _q2(max(snapshot["disponible_real"], ZERO) / Decimal(remaining_days))

    week_ranges = [
        ("S1", 1, 7),
        ("S2", 8, 14),
        ("S3", 15, 21),
        ("S4", 22, 28),
    ]
    if days_in_month >= 29:
        week_ranges.append(("S5", 29, days_in_month))

    month_txs = list(
        Transaction.objects.filter(
            owner=user,
            date__gte=month_start,
            date__lte=month_end,
            kind__in=[Transaction.Kind.INCOME, Transaction.Kind.EXPENSE],
        ).only("date", "kind", "amount", "income_cadence")
    )

    weekly_breakdown = []
    weekend_incomes: list[Decimal] = []
    for label, d_start, d_end in week_ranges:
        inc = ZERO
        exp = ZERO
        wknd_inc = ZERO
        for tx in month_txs:
            if d_start <= tx.date.day <= d_end:
                if tx.kind == Transaction.Kind.INCOME:
                    inc += tx.amount
                    if tx.income_cadence == Transaction.IncomeCadence.WEEKEND:
                        wknd_inc += tx.amount
                elif tx.kind == Transaction.Kind.EXPENSE:
                    exp += tx.amount
        if wknd_inc > ZERO:
            weekend_incomes.append(wknd_inc)
        weekly_breakdown.append(
            {
                "week": label,
                "range": f"{d_start}–{d_end}",
                "income": str(_q2(inc)),
                "expense": str(_q2(exp)),
                "net": str(_q2(inc - exp)),
                "weekend_income": str(_q2(wknd_inc)),
            }
        )

    weekend_avg = (
        _q2(sum(weekend_incomes, ZERO) / Decimal(len(weekend_incomes)))
        if weekend_incomes
        else ZERO
    )

    this_month_totals = _period_totals(user, month_start, month_end)
    month_income = Decimal(this_month_totals["income"])
    month_expense = Decimal(this_month_totals["expense"])
    month_savings_rate = (
        str(_q1(((month_income - month_expense) / month_income) * Decimal("100")))
        if month_income > ZERO
        else None
    )

    budgets = compute_budgets_summary(user, year, month)
    budgets_alert_count = sum(1 for b in budgets if b["status"] in {"warning", "danger"})

    return {
        "year": year,
        "month": month,
        "today_date": today.isoformat(),
        "disponible_real": str(snapshot["disponible_real"]),
        "operational_total": str(snapshot["operational_total"]),
        "card_debt_total": str(snapshot["card_debt_total"]),
        "pending_fixed_expenses": str(snapshot["pending_fixed_expenses"]),
        "pending_fixed_count": snapshot["pending_fixed_count"],
        "cumulative_savings": str(snapshot["cumulative_savings"]),
        "daily_suggested_pace": str(daily_pace),
        "remaining_days_in_month": remaining_days,
        "month_savings_rate_pct": month_savings_rate,
        "weekend_average_income": str(weekend_avg),
        "budgets_alert_count": budgets_alert_count,
        "budgets_preview": budgets[:4],
        "periods": {
            "today": _period_totals(user, today, today),
            "week": _period_totals(user, week_start, week_end),
            "month": this_month_totals,
        },
        "weekly_breakdown": weekly_breakdown,
        "monthly_summary": compute_monthly_summary_series(user, year, month, months=6),
        "goals": compute_goals_progress(user),
    }


# ---------------------------------------------------------------------------
# Phase 3: Cumulative Savings Vault, Close/Reopen Month & Cascade Recalc
# ---------------------------------------------------------------------------

def is_month_closed(user, year: int, month: int) -> bool:
    return MonthlySavingsSnapshot.objects.filter(
        owner=user, year=year, month=month, is_closed=True
    ).exists()


def compute_month_savings_metrics(user, year: int, month: int) -> dict:
    days_in_month = calendar.monthrange(year, month)[1]
    start_date = date(year, month, 1)
    end_date = date(year, month, days_in_month)

    totals = (
        Transaction.objects.filter(
            owner=user,
            date__gte=start_date,
            date__lte=end_date,
            kind__in=[
                Transaction.Kind.INCOME,
                Transaction.Kind.EXPENSE,
                Transaction.Kind.SAVINGS_IN,
                Transaction.Kind.SAVINGS_OUT,
            ],
        )
        .values("kind")
        .annotate(total=Sum("amount"))
    )
    by_kind = {k: ZERO for k in ("income", "expense", "savings_in", "savings_out")}
    for row in totals:
        by_kind[row["kind"]] = _q2(row["total"] or ZERO)

    income = by_kind["income"]
    expense = by_kind["expense"]
    s_in = by_kind["savings_in"]
    s_out = by_kind["savings_out"]
    net_saved = _q2(s_in - s_out)

    # Plan v2 §4.E:
    # Excedente sugerido al cerrar = ingresos - gastos - aportes ya hechos en el mes + retiros del mes.
    # Si es negativo, no se aporta.
    raw_surplus = _q2(income - expense - s_in + s_out)
    suggested_surplus = _q2(max(raw_surplus, ZERO))
    savings_rate_pct = (
        str(_q1((net_saved / income) * Decimal("100"))) if income > ZERO else None
    )

    return {
        "total_income": income,
        "total_expense": expense,
        "savings_in": s_in,
        "savings_out": s_out,
        "net_saved_month": net_saved,
        "raw_surplus": raw_surplus,
        "suggested_surplus": suggested_surplus,
        "savings_rate_pct": savings_rate_pct,
    }


def recalculate_savings_cascade(user) -> None:
    """
    Recalcula cronológicamente todos los MonthlySavingsSnapshot del usuario
    aplicando Acumulado(n) = Acumulado(n-1) + Aportes(n) - Retiros(n).
    Al reabrir, editar y volver a cerrar un mes, actualiza ese mes y todos los siguientes.
    """
    snapshots = list(
        MonthlySavingsSnapshot.objects.filter(owner=user).order_by("year", "month")
    )
    if not snapshots:
        return

    all_txs = list(
        Transaction.objects.filter(
            owner=user,
            kind__in=[
                Transaction.Kind.INCOME,
                Transaction.Kind.EXPENSE,
                Transaction.Kind.SAVINGS_IN,
                Transaction.Kind.SAVINGS_OUT,
            ],
        ).only("date", "kind", "amount")
    )

    month_buckets: dict[tuple[int, int], dict[str, Decimal]] = {}
    for tx in all_txs:
        key = (tx.date.year, tx.date.month)
        if key not in month_buckets:
            month_buckets[key] = {
                "income": ZERO,
                "expense": ZERO,
                "savings_in": ZERO,
                "savings_out": ZERO,
            }
        month_buckets[key][tx.kind] += tx.amount

    for snap in snapshots:
        key = (snap.year, snap.month)
        if key not in month_buckets:
            month_buckets[key] = {
                "income": ZERO,
                "expense": ZERO,
                "savings_in": ZERO,
                "savings_out": ZERO,
            }

    sorted_keys = sorted(month_buckets.keys())
    snap_by_key = {(s.year, s.month): s for s in snapshots}

    running_cumulative = ZERO
    to_update: list[MonthlySavingsSnapshot] = []
    for key in sorted_keys:
        b = month_buckets[key]
        inc = _q2(b["income"])
        exp = _q2(b["expense"])
        net_saved = _q2(b["savings_in"] - b["savings_out"])
        running_cumulative = _q2(running_cumulative + net_saved)

        snap = snap_by_key.get(key)
        if snap is not None:
            snap.total_income = inc
            snap.total_expense = exp
            snap.net_saved_month = net_saved
            snap.cumulative_savings = running_cumulative
            to_update.append(snap)

    if to_update:
        MonthlySavingsSnapshot.objects.bulk_update(
            to_update,
            ["total_income", "total_expense", "net_saved_month", "cumulative_savings"],
        )


def build_savings_overview_payload(user, year: int, month: int, months: int = 8) -> dict:
    periods: list[tuple[int, int]] = []
    cur_y, cur_m = year, month
    for _ in range(months):
        periods.append((cur_y, cur_m))
        cur_m -= 1
        if cur_m == 0:
            cur_m = 12
            cur_y -= 1
    periods.reverse()

    first_y, first_m = periods[0]
    last_y, last_m = periods[-1]
    window_start = date(first_y, first_m, 1)
    window_end = date(last_y, last_m, calendar.monthrange(last_y, last_m)[1])

    # Cumulative savings strictly before window_start
    prior_totals = (
        Transaction.objects.filter(
            owner=user,
            date__lt=window_start,
            kind__in=[Transaction.Kind.SAVINGS_IN, Transaction.Kind.SAVINGS_OUT],
        )
        .values("kind")
        .annotate(total=Sum("amount"))
    )
    prior_in = ZERO
    prior_out = ZERO
    for row in prior_totals:
        if row["kind"] == Transaction.Kind.SAVINGS_IN:
            prior_in = row["total"] or ZERO
        elif row["kind"] == Transaction.Kind.SAVINGS_OUT:
            prior_out = row["total"] or ZERO
    running_cum = _q2(prior_in - prior_out)

    # Window transactions
    window_txs = Transaction.objects.filter(
        owner=user,
        date__gte=window_start,
        date__lte=window_end,
        kind__in=[
            Transaction.Kind.INCOME,
            Transaction.Kind.EXPENSE,
            Transaction.Kind.SAVINGS_IN,
            Transaction.Kind.SAVINGS_OUT,
        ],
    ).only("date", "kind", "amount")

    buckets: dict[tuple[int, int], dict[str, Decimal]] = {
        p: {"income": ZERO, "expense": ZERO, "savings_in": ZERO, "savings_out": ZERO}
        for p in periods
    }
    for tx in window_txs:
        key = (tx.date.year, tx.date.month)
        if key in buckets:
            buckets[key][tx.kind] += tx.amount

    snapshots = {
        (s.year, s.month): s
        for s in MonthlySavingsSnapshot.objects.filter(owner=user)
    }

    evolution = []
    for y, m in periods:
        b = buckets[(y, m)]
        inc = _q2(b["income"])
        exp = _q2(b["expense"])
        net_saved = _q2(b["savings_in"] - b["savings_out"])
        running_cum = _q2(running_cum + net_saved)
        snap = snapshots.get((y, m))
        is_closed = bool(snap and snap.is_closed)
        savings_rate = (
            str(_q1((net_saved / inc) * Decimal("100"))) if inc > ZERO else None
        )
        evolution.append(
            {
                "year": y,
                "month": m,
                "label": f"{MONTH_NAMES_ES[m]} {y}",
                "income": str(inc),
                "expense": str(exp),
                "net_saved_month": str(net_saved),
                "cumulative_savings": str(running_cum),
                "savings_rate_pct": savings_rate,
                "is_closed": is_closed,
            }
        )

    sel_metrics = compute_month_savings_metrics(user, year, month)
    sel_snap = snapshots.get((year, month))
    total_cumulative = compute_cumulative_savings(user)
    total_assigned = compute_total_assigned_to_goals(user)
    unassigned = _q2(max(total_cumulative - total_assigned, ZERO))

    return {
        "cumulative_savings": str(total_cumulative),
        "total_assigned_to_goals": str(total_assigned),
        "unassigned_savings": str(unassigned),
        "selected_month": {
            "year": year,
            "month": month,
            "label": f"{MONTH_NAMES_ES[month]} {year}",
            "is_closed": bool(sel_snap and sel_snap.is_closed),
            "closed_at": sel_snap.closed_at.isoformat() if (sel_snap and sel_snap.closed_at) else None,
            "has_closing_deposit": bool(sel_snap and sel_snap.closing_transaction_id),
            "total_income": str(sel_metrics["total_income"]),
            "total_expense": str(sel_metrics["total_expense"]),
            "savings_in": str(sel_metrics["savings_in"]),
            "savings_out": str(sel_metrics["savings_out"]),
            "net_saved_month": str(sel_metrics["net_saved_month"]),
            "raw_surplus": str(sel_metrics["raw_surplus"]),
            "suggested_surplus": str(sel_metrics["suggested_surplus"]),
            "savings_rate_pct": sel_metrics["savings_rate_pct"],
        },
        "monthly_evolution": evolution,
        "goals": compute_goals_progress(user),
    }


def evaluate_transaction_alerts(
    user,
    tx: Transaction,
    currency: str = "COP",
    is_update: bool = False,
    auto_saved_amount: Decimal = ZERO,
) -> list[dict]:
    """
    Evalúa y devuelve `alerts[]` para renderizar Toasts en React:
    - Éxito (con operation_id para botón Deshacer).
    - Ahorro automático aplicado (info).
    - Presupuesto categoría: preventivo (>= umbral, default 75%) o crítico (>= 100%).
    - Saldo insuficiente por cuenta operativa (< 0): crítico.
    - Disponible Real: negativo (< 0) crítico, o por debajo del mínimo configurado: preventivo.
    """
    op_id_str = str(tx.operation_id)
    alerts: list[dict] = [
        {
            "level": "success",
            "code": "transaction_updated" if is_update else "transaction_created",
            "title": "Movimiento actualizado" if is_update else "Movimiento registrado",
            "message": f"{tx.get_kind_display()} de {format_currency_simple(tx.amount, currency)} guardado.",
            "operation_id": None if is_update else op_id_str,
        }
    ]

    if auto_saved_amount > ZERO:
        alerts.append(
            {
                "level": "info",
                "code": "auto_savings_applied",
                "title": "Ahorro automático apartado",
                "message": f"Se apartaron {format_currency_simple(auto_saved_amount, currency)} a tu ahorro acumulado.",
            }
        )

    # Goal reached milestone (info Toast)
    if tx.kind == Transaction.Kind.SAVINGS_IN and tx.goal_id is not None:
        goals = compute_goals_progress(user)
        g_info = next((g for g in goals if g["id"] == tx.goal_id), None)
        if g_info and Decimal(g_info["progress_pct"]) >= Decimal("100.0"):
            alerts.append(
                {
                    "level": "info",
                    "code": "savings_goal_reached",
                    "title": f"Meta alcanzada · {g_info['name']}",
                    "message": f"Completaste el {g_info['progress_pct']}% de tu meta de ahorro.",
                }
            )

    # Budget alert evaluation (Phase 2)
    if tx.kind == Transaction.Kind.EXPENSE and tx.category_id is not None:
        budgets = compute_budgets_summary(user, tx.date.year, tx.date.month)
        cat_budget = next((b for b in budgets if b["category"] == tx.category_id), None)
        if cat_budget is not None:
            pct = Decimal(cat_budget["progress_pct"])
            if cat_budget["status"] == "danger":
                alerts.append(
                    {
                        "level": "danger",
                        "code": "budget_exceeded",
                        "title": f"Presupuesto excedido · {cat_budget['category_name']}",
                        "message": (
                            f"Alcanzaste el {pct}% ({format_currency_simple(Decimal(cat_budget['spent']), currency)} "
                            f"de {format_currency_simple(Decimal(cat_budget['amount']), currency)})."
                        ),
                    }
                )
            elif cat_budget["status"] == "warning":
                alerts.append(
                    {
                        "level": "warning",
                        "code": "budget_threshold_warning",
                        "title": f"Alerta de presupuesto · {cat_budget['category_name']}",
                        "message": (
                            f"Llevas el {pct}% de tu límite mensual "
                            f"(umbral {cat_budget['threshold_pct']}%)."
                        ),
                    }
                )

    snapshot = compute_financial_snapshot(user, year=tx.date.year, month=tx.date.month)
    balances = snapshot["balances"]

    # Operational account negative balance alert
    if tx.account.account_type != Account.AccountType.CARD:
        acc_bal = balances.get(tx.account_id, ZERO)
        if acc_bal < ZERO:
            alerts.append(
                {
                    "level": "danger",
                    "code": "insufficient_account_balance",
                    "title": "Saldo insuficiente",
                    "message": (
                        f"Tu cuenta {tx.account.name} quedó en saldo negativo "
                        f"({format_currency_simple(acc_bal, currency)})."
                    ),
                }
            )

    # Global Disponible Real critical / low warning
    min_threshold = get_min_available_threshold(user)
    if snapshot["disponible_real"] < ZERO:
        alerts.append(
            {
                "level": "danger",
                "code": "negative_disponible_real",
                "title": "Disponible Real negativo",
                "message": (
                    f"Tu Disponible Real cayó a "
                    f"{format_currency_simple(snapshot['disponible_real'], currency)}."
                ),
            }
        )
    elif min_threshold > ZERO and snapshot["disponible_real"] < min_threshold:
        alerts.append(
            {
                "level": "warning",
                "code": "low_disponible_real",
                "title": "Disponible Real bajo",
                "message": (
                    f"Tu Disponible Real ({format_currency_simple(snapshot['disponible_real'], currency)}) "
                    f"está por debajo de tu mínimo ({format_currency_simple(min_threshold, currency)})."
                ),
            }
        )

    return alerts
