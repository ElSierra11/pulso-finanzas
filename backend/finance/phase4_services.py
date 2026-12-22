import calendar
import csv
import io
import re
import unicodedata
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from django.db import transaction as db_transaction
from django.utils import timezone
from rest_framework import serializers

from accounts.models import DEFAULT_PREFERENCES, UserProfile

from .models import (
    Account,
    Category,
    CategoryBudget,
    MonthlySavingsSnapshot,
    RecurringRule,
    SavingsGoal,
    Transaction,
)
from .services import (
    ZERO,
    _q1,
    _q2,
    get_user_preferences,
    recalculate_savings_cascade,
)

CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _normalize(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text.lower())
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch))


# ---------------------------------------------------------------------------
# 1. Natural Language Quick-Add Parser (preview only, never writes to DB)
# ---------------------------------------------------------------------------

INCOME_KEYWORDS = {
    "ingreso",
    "salario",
    "sueldo",
    "nomina",
    "quincena",
    "finde",
    "freelance",
    "honorarios",
    "bono",
    "venta",
    "propina",
    "cobro",
    "turno",
    "pago recibido",
}

SAVINGS_KEYWORDS = {
    "ahorro",
    "ahorrar",
    "apartar",
    "boveda",
    "meta",
}

CATEGORY_KEYWORDS: list[tuple[set[str], list[str]]] = [
    (
        {"almuerzo", "desayuno", "cena", "comida", "cafe", "tinto", "mercado", "super", "domicilio", "rappi", "restaurante", "pan", "hamburguesa", "pizza", "pollo"},
        ["alimentacion", "comida", "mercado"],
    ),
    (
        {"uber", "didi", "indrive", "taxi", "bus", "transmilenio", "metro", "pasaje", "gasolina", "parqueadero", "peaje", "transporte"},
        ["transporte"],
    ),
    (
        {"arriendo", "alquiler", "luz", "agua", "gas", "internet", "servicios", "administracion", "celular", "plan"},
        ["vivienda", "servicios"],
    ),
    (
        {"farmacia", "drogueria", "medico", "doctor", "eps", "salud", "dentista", "medicamento"},
        ["salud"],
    ),
    (
        {"cine", "netflix", "spotify", "concierto", "fiesta", "bar", "cerveza", "juego", "entretenimiento", "salida"},
        ["entretenimiento"],
    ),
    (
        {"ropa", "zapatos", "camisa", "amazon", "mercadolibre", "compra", "compras"},
        ["compras"],
    ),
    (
        {"curso", "libro", "universidad", "colegio", "educacion", "clase"},
        ["educacion"],
    ),
    (
        {"finde", "sabado", "domingo", "turno"},
        ["fin de semana"],
    ),
    (
        {"salario", "sueldo", "nomina", "quincena"},
        ["salario"],
    ),
    (
        {"freelance", "semanal", "proyecto", "cliente"},
        ["semanal", "freelance"],
    ),
]

ACCOUNT_ALIASES: list[tuple[set[str], str]] = [
    ({"efectivo", "cash", "billete", "plata"}, Account.AccountType.CASH),
    ({"nequi", "daviplata", "billetera", "wallet", "dale"}, Account.AccountType.WALLET),
    ({"tarjeta", "credito", "tc", "visa", "mastercard", "amex"}, Account.AccountType.CARD),
    ({"banco", "bancolombia", "davivienda", "bbva", "nu", "cuenta", "transferencia"}, Account.AccountType.BANK),
]

AMOUNT_REGEX = re.compile(
    r"(?<!\w)\$?\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*([kmKM])?(?!\w)"
)


def _parse_amount_match(num_str: str, suffix: str | None) -> Decimal | None:
    s = num_str.strip()
    if suffix:
        clean = s.replace(",", ".")
        try:
            val = Decimal(clean)
        except InvalidOperation:
            return None
        mult = Decimal("1000") if suffix.lower() == "k" else Decimal("1000000")
        return _q2(val * mult)

    # Without suffix: handle Colombian thousands dots (e.g. 25.000 or 1.250.000)
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+", s):
        clean = s.replace(".", "")
    elif re.fullmatch(r"\d{1,3}(?:,\d{3})+", s):
        clean = s.replace(",", "")
    else:
        clean = s.replace(",", ".")
    try:
        val = Decimal(clean)
    except InvalidOperation:
        return None
    return _q2(val) if val > ZERO else None


def parse_natural_transaction(user, text: str) -> dict:
    raw = (text or "").strip()
    norm = _normalize(raw)
    words = set(re.findall(r"[a-z0-9]+", norm))

    # 1. Extract amount
    amount = None
    amount_span = None
    for m in AMOUNT_REGEX.finditer(raw):
        parsed = _parse_amount_match(m.group(1), m.group(2))
        if parsed and parsed > ZERO:
            amount = parsed
            amount_span = m.span()
            break

    # 2. Extract date ("ayer", "hoy")
    tx_date = timezone.localdate()
    if "ayer" in words:
        tx_date = tx_date - timedelta(days=1)

    # 3. Detect kind & income cadence
    kind = Transaction.Kind.EXPENSE
    income_cadence = ""

    if words & SAVINGS_KEYWORDS:
        kind = Transaction.Kind.SAVINGS_IN
    elif (words & INCOME_KEYWORDS) or ("fin de semana" in norm) or ("pago" in words and ("finde" in words or "semanal" in words or "mensual" in words)):
        kind = Transaction.Kind.INCOME
        if "finde" in words or "fin de semana" in norm or "sabado" in words or "domingo" in words:
            income_cadence = Transaction.IncomeCadence.WEEKEND
        elif "semanal" in words or "semana" in words:
            income_cadence = Transaction.IncomeCadence.WEEKLY
        elif "salario" in words or "sueldo" in words or "mensual" in words or "nomina" in words or "quincena" in words:
            income_cadence = Transaction.IncomeCadence.MONTHLY
        else:
            income_cadence = Transaction.IncomeCadence.OCCASIONAL

    # 4. Match user's Account (exact/substring match first, then alias by account_type)
    user_accounts = list(Account.objects.filter(owner=user))
    selectable_accounts = (
        [a for a in user_accounts if a.account_type != Account.AccountType.CARD]
        if kind == Transaction.Kind.SAVINGS_IN
        else user_accounts
    )
    matched_account = None
    for acc in selectable_accounts:
        acc_norm = _normalize(acc.name)
        acc_tokens = [t for t in re.findall(r"[a-z0-9]+", acc_norm) if len(t) >= 3]
        if acc_norm in norm or any(t in words for t in acc_tokens):
            matched_account = acc
            break

    if matched_account is None:
        for alias_words, acc_type in ACCOUNT_ALIASES:
            if words & alias_words:
                matched_account = next(
                    (a for a in selectable_accounts if a.account_type == acc_type),
                    None,
                )
                if matched_account:
                    break

    if matched_account is None and selectable_accounts:
        matched_account = selectable_accounts[0]

    # 5. Match user's Category
    matched_category = None
    if kind in {Transaction.Kind.EXPENSE, Transaction.Kind.INCOME}:
        cat_kind = Category.Kind.INCOME if kind == Transaction.Kind.INCOME else Category.Kind.EXPENSE
        user_cats = list(Category.objects.filter(owner=user, kind=cat_kind))

        for cat in user_cats:
            cat_norm = _normalize(cat.name)
            cat_tokens = [t for t in re.findall(r"[a-z0-9]+", cat_norm) if len(t) >= 3]
            if cat_norm in norm or any(t in words for t in cat_tokens):
                matched_category = cat
                break

        if matched_category is None:
            for trigger_words, target_hints in CATEGORY_KEYWORDS:
                if words & trigger_words:
                    for cat in user_cats:
                        c_norm = _normalize(cat.name)
                        if any(h in c_norm for h in target_hints):
                            matched_category = cat
                            break
                    if matched_category:
                        break

    # 6. Build clean description
    desc = raw
    if amount_span:
        desc = (raw[: amount_span[0]] + " " + raw[amount_span[1] :]).strip()
    desc = re.sub(r"\s+", " ", desc).strip(" -·,")
    if not desc:
        desc = matched_category.name if matched_category else raw

    return {
        "raw_text": raw,
        "kind": kind,
        "amount": str(amount) if amount is not None else None,
        "date": tx_date.isoformat(),
        "income_cadence": income_cadence,
        "account": matched_account.id if matched_account else None,
        "account_name": matched_account.name if matched_account else None,
        "category": matched_category.id if matched_category else None,
        "category_name": matched_category.name if matched_category else None,
        "description": desc[:240],
        "needs_review": matched_category is None and kind in {Transaction.Kind.EXPENSE, Transaction.Kind.INCOME},
    }


# ---------------------------------------------------------------------------
# 2. Analytics & Ant Expenses ("Gastos Hormiga")
# ---------------------------------------------------------------------------

def compute_analytics_leaks(
    user,
    year: int,
    month: int,
    threshold_override: Decimal | None = None,
) -> dict:
    prefs = get_user_preferences(user)
    if threshold_override is not None:
        threshold = _q2(threshold_override)
    else:
        try:
            threshold = _q2(Decimal(str(prefs.get("ant_expense_threshold", "30000.00"))))
        except (InvalidOperation, ValueError):
            threshold = Decimal("30000.00")

    days_in_month = calendar.monthrange(year, month)[1]
    start_date = date(year, month, 1)
    end_date = date(year, month, days_in_month)

    expenses = list(
        Transaction.objects.filter(
            owner=user,
            kind=Transaction.Kind.EXPENSE,
            date__gte=start_date,
            date__lte=end_date,
        )
        .select_related("category", "account")
        .order_by("-date", "-id")
    )

    total_expenses = _q2(sum((tx.amount for tx in expenses), ZERO))

    # Category distribution
    cat_map: dict[str, dict] = {}
    for tx in expenses:
        key = str(tx.category_id or "none")
        if key not in cat_map:
            cat_map[key] = {
                "category_id": tx.category_id,
                "name": tx.category.name if tx.category else "Sin categoría",
                "icon": tx.category.icon if tx.category else "tag",
                "color": tx.category.color if tx.category else "muted",
                "total": ZERO,
                "count": 0,
            }
        cat_map[key]["total"] += tx.amount
        cat_map[key]["count"] += 1

    category_breakdown = []
    for entry in sorted(cat_map.values(), key=lambda x: x["total"], reverse=True):
        pct = (
            _q1((entry["total"] / total_expenses) * Decimal("100"))
            if total_expenses > ZERO
            else Decimal("0.0")
        )
        category_breakdown.append(
            {
                "category_id": entry["category_id"],
                "name": entry["name"],
                "icon": entry["icon"],
                "color": entry["color"],
                "total": str(_q2(entry["total"])),
                "pct": str(pct),
                "count": entry["count"],
            }
        )

    # Ant expenses (<= threshold)
    ant_txs = [tx for tx in expenses if tx.amount <= threshold]
    ant_total = _q2(sum((tx.amount for tx in ant_txs), ZERO))
    ant_share_pct = (
        _q1((ant_total / total_expenses) * Decimal("100"))
        if total_expenses > ZERO
        else Decimal("0.0")
    )
    annual_savings_20pct = _q2(ant_total * Decimal("0.20") * Decimal("12"))

    # Group ant expenses by description/category to spot top leaks
    leak_groups: dict[str, dict] = {}
    for tx in ant_txs:
        label = (tx.description or (tx.category.name if tx.category else "Gasto pequeño")).strip()
        gkey = _normalize(label)
        if gkey not in leak_groups:
            leak_groups[gkey] = {
                "label": label,
                "category_name": tx.category.name if tx.category else "Sin categoría",
                "category_icon": tx.category.icon if tx.category else "tag",
                "count": 0,
                "total": ZERO,
            }
        leak_groups[gkey]["count"] += 1
        leak_groups[gkey]["total"] += tx.amount

    top_leaks = [
        {
            "label": g["label"],
            "category_name": g["category_name"],
            "category_icon": g["category_icon"],
            "count": g["count"],
            "total": str(_q2(g["total"])),
            "annual_savings_20pct": str(_q2(g["total"] * Decimal("0.20") * Decimal("12"))),
        }
        for g in sorted(leak_groups.values(), key=lambda x: (x["total"], x["count"]), reverse=True)[:8]
    ]

    pending_review_count = Transaction.objects.filter(owner=user, needs_review=True).count()

    return {
        "year": year,
        "month": month,
        "total_expenses": str(total_expenses),
        "threshold": str(threshold),
        "ant_total": str(ant_total),
        "ant_count": len(ant_txs),
        "ant_share_pct": str(ant_share_pct),
        "annual_savings_if_reduced_20pct": str(annual_savings_20pct),
        "pending_review_count": pending_review_count,
        "category_breakdown": category_breakdown,
        "top_leaks": top_leaks,
    }


# ---------------------------------------------------------------------------
# 3. Safe CSV Export (OWASP formula injection neutralization)
# ---------------------------------------------------------------------------

def sanitize_csv_cell(value) -> str:
    if value is None:
        return ""
    s = str(value)
    if s and s[0] in CSV_FORMULA_PREFIXES:
        return f"'{s}"
    return s


def build_csv_export(user, year: int | None = None, month: int | None = None) -> str:
    qs = Transaction.objects.filter(owner=user).select_related(
        "account", "to_account", "category", "goal"
    )
    if year is not None:
        qs = qs.filter(date__year=year)
    if month is not None:
        qs = qs.filter(date__month=month)

    buf = io.StringIO()
    # UTF-8 BOM for Excel Spanish accents
    buf.write("\ufeff")
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Fecha",
            "Tipo",
            "Monto",
            "Cuenta",
            "Cuenta Destino",
            "Categoría",
            "Frecuencia Ingreso",
            "Meta",
            "Descripción",
        ]
    )
    for tx in qs.order_by("-date", "-id"):
        writer.writerow(
            [
                tx.date.isoformat(),
                sanitize_csv_cell(tx.get_kind_display()),
                str(tx.amount),
                sanitize_csv_cell(tx.account.name),
                sanitize_csv_cell(tx.to_account.name if tx.to_account else ""),
                sanitize_csv_cell(tx.category.name if tx.category else ""),
                sanitize_csv_cell(tx.get_income_cadence_display() if tx.income_cadence else ""),
                sanitize_csv_cell(tx.goal.name if tx.goal else ""),
                sanitize_csv_cell(tx.description),
            ]
        )
    return buf.getvalue()


# ---------------------------------------------------------------------------
# 4. Validated JSON Backup & Restore (strictly scoped to current user)
# ---------------------------------------------------------------------------

BACKUP_VERSION = 1


def export_user_backup_json(user) -> dict:
    prefs = get_user_preferences(user)
    accounts = [
        {
            "id": a.id,
            "name": a.name,
            "account_type": a.account_type,
            "initial_balance": str(a.initial_balance),
            "credit_limit": str(a.credit_limit) if a.credit_limit is not None else None,
            "cutoff_day": a.cutoff_day,
            "payment_day": a.payment_day,
            "icon": a.icon,
            "color": a.color,
        }
        for a in Account.objects.filter(owner=user).order_by("id")
    ]
    categories = [
        {
            "id": c.id,
            "name": c.name,
            "kind": c.kind,
            "alert_threshold_pct": c.alert_threshold_pct,
            "icon": c.icon,
            "color": c.color,
        }
        for c in Category.objects.filter(owner=user).order_by("id")
    ]
    budgets = [
        {
            "category_id": b.category_id,
            "year": b.year,
            "month": b.month,
            "amount": str(b.amount),
        }
        for b in CategoryBudget.objects.filter(owner=user).order_by("year", "month", "id")
    ]
    recurring_rules = [
        {
            "id": r.id,
            "name": r.name,
            "kind": r.kind,
            "amount": str(r.amount),
            "frequency": r.frequency,
            "start_date": r.start_date.isoformat(),
            "due_day": r.due_day,
            "account_id": r.account_id,
            "category_id": r.category_id,
            "active": r.active,
        }
        for r in RecurringRule.objects.filter(owner=user).order_by("id")
    ]
    goals = [
        {
            "id": g.id,
            "name": g.name,
            "icon": g.icon,
            "color": g.color,
            "target_amount": str(g.target_amount),
            "target_date": g.target_date.isoformat() if g.target_date else None,
        }
        for g in SavingsGoal.objects.filter(owner=user).order_by("id")
    ]
    transactions = [
        {
            "id": t.id,
            "kind": t.kind,
            "amount": str(t.amount),
            "date": t.date.isoformat(),
            "income_cadence": t.income_cadence,
            "account_id": t.account_id,
            "to_account_id": t.to_account_id,
            "category_id": t.category_id,
            "goal_id": t.goal_id,
            "recurring_rule_id": t.recurring_rule_id,
            "period": t.period,
            "operation_id": str(t.operation_id),
            "description": t.description,
            "needs_review": t.needs_review,
        }
        for t in Transaction.objects.filter(owner=user).order_by("date", "id")
    ]
    snapshots = [
        {
            "year": s.year,
            "month": s.month,
            "is_closed": s.is_closed,
            "closing_transaction_id": s.closing_transaction_id,
            "closed_at": s.closed_at.isoformat() if s.closed_at else None,
        }
        for s in MonthlySavingsSnapshot.objects.filter(owner=user).order_by("year", "month")
    ]

    return {
        "version": BACKUP_VERSION,
        "exported_at": timezone.now().isoformat(),
        "preferences": prefs,
        "accounts": accounts,
        "categories": categories,
        "budgets": budgets,
        "recurring_rules": recurring_rules,
        "goals": goals,
        "transactions": transactions,
        "snapshots": snapshots,
    }


def _parse_dec(val, field_name: str, allow_zero: bool = True, allow_negative: bool = False) -> Decimal:
    try:
        dec = _q2(Decimal(str(val)))
    except (InvalidOperation, ValueError, TypeError):
        raise serializers.ValidationError({field_name: f"Valor decimal inválido: {val}"})
    if not allow_negative and dec < ZERO:
        raise serializers.ValidationError({field_name: "El valor no puede ser negativo."})
    if not allow_zero and dec == ZERO:
        raise serializers.ValidationError({field_name: "El valor debe ser mayor que cero."})
    return dec


def _parse_iso_date(val, field_name: str) -> date:
    try:
        return date.fromisoformat(str(val))
    except (ValueError, TypeError):
        raise serializers.ValidationError({field_name: f"Fecha ISO inválida: {val}"})


def restore_user_backup_json(user, payload: dict) -> dict:
    if not isinstance(payload, dict):
        raise serializers.ValidationError({"detail": "El archivo de respaldo debe ser un objeto JSON."})
    if payload.get("version") != BACKUP_VERSION:
        raise serializers.ValidationError(
            {"version": f"Versión de respaldo no soportada. Esperada: {BACKUP_VERSION}."}
        )

    for key in ("accounts", "categories", "budgets", "recurring_rules", "goals", "transactions", "snapshots"):
        if not isinstance(payload.get(key), list):
            raise serializers.ValidationError({key: f"El campo '{key}' debe ser una lista."})

    valid_account_types = set(Account.AccountType.values)
    valid_cat_kinds = set(Category.Kind.values)
    valid_rec_kinds = set(RecurringRule.Kind.values)
    valid_rec_freqs = set(RecurringRule.Frequency.values)
    valid_tx_kinds = set(Transaction.Kind.values)
    valid_cadences = {""} | set(Transaction.IncomeCadence.values)

    # Pre-validate entire payload before touching DB
    account_ids_in_payload = set()
    for acc in payload["accounts"]:
        if not isinstance(acc, dict) or "id" not in acc or not acc.get("name"):
            raise serializers.ValidationError({"accounts": "Cuenta inválida en el respaldo."})
        if acc.get("account_type") not in valid_account_types:
            raise serializers.ValidationError({"accounts": f"Tipo de cuenta inválido: {acc.get('account_type')}"})
        _parse_dec(acc.get("initial_balance", "0"), "accounts.initial_balance", allow_negative=True)
        if acc.get("credit_limit") is not None:
            _parse_dec(acc["credit_limit"], "accounts.credit_limit")
        account_ids_in_payload.add(acc["id"])

    category_ids_in_payload = set()
    for cat in payload["categories"]:
        if not isinstance(cat, dict) or "id" not in cat or not cat.get("name"):
            raise serializers.ValidationError({"categories": "Categoría inválida en el respaldo."})
        if cat.get("kind") not in valid_cat_kinds:
            raise serializers.ValidationError({"categories": f"Tipo de categoría inválido: {cat.get('kind')}"})
        category_ids_in_payload.add(cat["id"])

    goal_ids_in_payload = set()
    for g in payload["goals"]:
        if not isinstance(g, dict) or "id" not in g or not g.get("name"):
            raise serializers.ValidationError({"goals": "Meta inválida en el respaldo."})
        _parse_dec(g.get("target_amount"), "goals.target_amount", allow_zero=False)
        if g.get("target_date"):
            _parse_iso_date(g["target_date"], "goals.target_date")
        goal_ids_in_payload.add(g["id"])

    for b in payload["budgets"]:
        if not isinstance(b, dict) or b.get("category_id") not in category_ids_in_payload:
            raise serializers.ValidationError({"budgets": "Presupuesto referencia una categoría inexistente."})
        _parse_dec(b.get("amount"), "budgets.amount", allow_zero=False)

    rule_ids_in_payload = set()
    for r in payload["recurring_rules"]:
        if not isinstance(r, dict) or "id" not in r or not r.get("name"):
            raise serializers.ValidationError({"recurring_rules": "Regla recurrente inválida."})
        if r.get("kind") not in valid_rec_kinds or r.get("frequency") not in valid_rec_freqs:
            raise serializers.ValidationError({"recurring_rules": "Tipo o frecuencia inválida en regla recurrente."})
        if r.get("account_id") not in account_ids_in_payload:
            raise serializers.ValidationError({"recurring_rules": "Regla referencia una cuenta inexistente."})
        if r.get("category_id") is not None and r.get("category_id") not in category_ids_in_payload:
            raise serializers.ValidationError({"recurring_rules": "Regla referencia una categoría inexistente."})
        _parse_dec(r.get("amount"), "recurring_rules.amount", allow_zero=False)
        _parse_iso_date(r.get("start_date"), "recurring_rules.start_date")
        rule_ids_in_payload.add(r["id"])

    tx_ids_in_payload = set()
    for t in payload["transactions"]:
        if not isinstance(t, dict) or t.get("kind") not in valid_tx_kinds:
            raise serializers.ValidationError({"transactions": "Movimiento con tipo inválido."})
        if t.get("account_id") not in account_ids_in_payload:
            raise serializers.ValidationError({"transactions": "Movimiento referencia cuenta inexistente."})
        if t.get("to_account_id") is not None and t.get("to_account_id") not in account_ids_in_payload:
            raise serializers.ValidationError({"transactions": "Movimiento referencia cuenta destino inexistente."})
        if t.get("category_id") is not None and t.get("category_id") not in category_ids_in_payload:
            raise serializers.ValidationError({"transactions": "Movimiento referencia categoría inexistente."})
        if t.get("goal_id") is not None and t.get("goal_id") not in goal_ids_in_payload:
            raise serializers.ValidationError({"transactions": "Movimiento referencia meta inexistente."})
        if t.get("recurring_rule_id") is not None and t.get("recurring_rule_id") not in rule_ids_in_payload:
            raise serializers.ValidationError({"transactions": "Movimiento referencia regla inexistente."})
        if t.get("income_cadence", "") not in valid_cadences:
            raise serializers.ValidationError({"transactions": "Frecuencia de ingreso inválida."})
        _parse_dec(t.get("amount"), "transactions.amount", allow_zero=False)
        _parse_iso_date(t.get("date"), "transactions.date")
        if "id" in t:
            tx_ids_in_payload.add(t["id"])

    # Atomic replace strictly for `user`
    with db_transaction.atomic():
        MonthlySavingsSnapshot.objects.filter(owner=user).delete()
        Transaction.objects.filter(owner=user).delete()
        RecurringRule.objects.filter(owner=user).delete()
        CategoryBudget.objects.filter(owner=user).delete()
        SavingsGoal.objects.filter(owner=user).delete()
        Category.objects.filter(owner=user).delete()
        Account.objects.filter(owner=user).delete()

        acc_map: dict = {}
        for acc in payload["accounts"]:
            created = Account.objects.create(
                owner=user,
                name=str(acc["name"])[:80],
                account_type=acc["account_type"],
                initial_balance=_parse_dec(acc.get("initial_balance", "0"), "initial_balance", allow_negative=True),
                credit_limit=(
                    _parse_dec(acc["credit_limit"], "credit_limit")
                    if acc.get("credit_limit") is not None
                    else None
                ),
                cutoff_day=acc.get("cutoff_day"),
                payment_day=acc.get("payment_day"),
                icon=str(acc.get("icon") or "wallet")[:40],
                color=str(acc.get("color") or "brand")[:24],
            )
            acc_map[acc["id"]] = created

        cat_map: dict = {}
        for cat in payload["categories"]:
            created = Category.objects.create(
                owner=user,
                name=str(cat["name"])[:60],
                kind=cat["kind"],
                alert_threshold_pct=max(1, min(100, int(cat.get("alert_threshold_pct", 75)))),
                icon=str(cat.get("icon") or "tag")[:40],
                color=str(cat.get("color") or "brand")[:24],
            )
            cat_map[cat["id"]] = created

        goal_map: dict = {}
        for g in payload["goals"]:
            created = SavingsGoal.objects.create(
                owner=user,
                name=str(g["name"])[:80],
                icon=str(g.get("icon") or "target")[:40],
                color=str(g.get("color") or "vault")[:24],
                target_amount=_parse_dec(g["target_amount"], "target_amount", allow_zero=False),
                target_date=_parse_iso_date(g["target_date"], "target_date") if g.get("target_date") else None,
            )
            goal_map[g["id"]] = created

        for b in payload["budgets"]:
            CategoryBudget.objects.create(
                owner=user,
                category=cat_map[b["category_id"]],
                year=int(b["year"]),
                month=int(b["month"]),
                amount=_parse_dec(b["amount"], "amount", allow_zero=False),
            )

        rule_map: dict = {}
        for r in payload["recurring_rules"]:
            created = RecurringRule.objects.create(
                owner=user,
                name=str(r["name"])[:100],
                kind=r["kind"],
                amount=_parse_dec(r["amount"], "amount", allow_zero=False),
                frequency=r["frequency"],
                start_date=_parse_iso_date(r["start_date"], "start_date"),
                due_day=max(1, min(31, int(r.get("due_day", 1)))),
                account=acc_map[r["account_id"]],
                category=cat_map[r["category_id"]] if r.get("category_id") is not None else None,
                active=bool(r.get("active", True)),
            )
            rule_map[r["id"]] = created

        tx_map: dict = {}
        for t in payload["transactions"]:
            try:
                op_uuid = uuid.UUID(str(t["operation_id"])) if t.get("operation_id") else uuid.uuid4()
            except ValueError:
                op_uuid = uuid.uuid4()
            created = Transaction.objects.create(
                owner=user,
                kind=t["kind"],
                amount=_parse_dec(t["amount"], "amount", allow_zero=False),
                date=_parse_iso_date(t["date"], "date"),
                income_cadence=t.get("income_cadence", ""),
                account=acc_map[t["account_id"]],
                to_account=acc_map[t["to_account_id"]] if t.get("to_account_id") is not None else None,
                category=cat_map[t["category_id"]] if t.get("category_id") is not None else None,
                goal=goal_map[t["goal_id"]] if t.get("goal_id") is not None else None,
                recurring_rule=rule_map[t["recurring_rule_id"]] if t.get("recurring_rule_id") is not None else None,
                period=str(t.get("period") or "")[:16],
                operation_id=op_uuid,
                description=str(t.get("description") or "")[:240],
                needs_review=bool(t.get("needs_review", False)),
            )
            if "id" in t:
                tx_map[t["id"]] = created

        for s in payload["snapshots"]:
            closed_at_val = None
            if s.get("closed_at"):
                try:
                    closed_at_val = datetime.fromisoformat(str(s["closed_at"]))
                except ValueError:
                    closed_at_val = timezone.now()
            MonthlySavingsSnapshot.objects.create(
                owner=user,
                year=int(s["year"]),
                month=int(s["month"]),
                is_closed=bool(s.get("is_closed", False)),
                closing_transaction=(
                    tx_map.get(s.get("closing_transaction_id"))
                    if s.get("closing_transaction_id") is not None
                    else None
                ),
                closed_at=closed_at_val,
            )

        recalculate_savings_cascade(user)

        if isinstance(payload.get("preferences"), dict):
            profile, _ = UserProfile.objects.get_or_create(user=user)
            merged = dict(DEFAULT_PREFERENCES)
            for k in DEFAULT_PREFERENCES:
                if k in payload["preferences"]:
                    merged[k] = payload["preferences"][k]
            profile.preferences = merged
            profile.save(update_fields=["preferences", "updated_at"])

    return {
        "restored": {
            "accounts": len(acc_map),
            "categories": len(cat_map),
            "budgets": len(payload["budgets"]),
            "recurring_rules": len(rule_map),
            "goals": len(goal_map),
            "transactions": len(tx_map),
            "snapshots": len(payload["snapshots"]),
        }
    }
