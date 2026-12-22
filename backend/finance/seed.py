from decimal import Decimal

from .models import Account, Category


DEFAULT_ACCOUNTS = [
    {"name": "Efectivo", "account_type": Account.AccountType.CASH, "icon": "banknote", "color": "income"},
    {"name": "Cuenta Bancaria", "account_type": Account.AccountType.BANK, "icon": "landmark", "color": "brand"},
    {"name": "Nequi / Billetera", "account_type": Account.AccountType.WALLET, "icon": "smartphone", "color": "vault"},
    {
        "name": "Tarjeta de Crédito",
        "account_type": Account.AccountType.CARD,
        "icon": "credit-card",
        "color": "danger",
        "credit_limit": Decimal("2000000.00"),
        "cutoff_day": 15,
        "payment_day": 30,
    },
]

DEFAULT_CATEGORIES = [
    # Gastos
    {"name": "Alimentación", "kind": Category.Kind.EXPENSE, "icon": "utensils", "color": "danger"},
    {"name": "Transporte", "kind": Category.Kind.EXPENSE, "icon": "car", "color": "warning"},
    {"name": "Vivienda y Servicios", "kind": Category.Kind.EXPENSE, "icon": "home", "color": "brand"},
    {"name": "Salud", "kind": Category.Kind.EXPENSE, "icon": "heart-pulse", "color": "danger"},
    {"name": "Entretenimiento", "kind": Category.Kind.EXPENSE, "icon": "film", "color": "info"},
    {"name": "Compras", "kind": Category.Kind.EXPENSE, "icon": "shopping-bag", "color": "brand"},
    {"name": "Educación", "kind": Category.Kind.EXPENSE, "icon": "graduation-cap", "color": "info"},
    {"name": "Otros gastos", "kind": Category.Kind.EXPENSE, "icon": "tag", "color": "muted"},
    # Ingresos
    {"name": "Salario mensual", "kind": Category.Kind.INCOME, "icon": "briefcase", "color": "income"},
    {"name": "Trabajo fin de semana", "kind": Category.Kind.INCOME, "icon": "calendar-clock", "color": "income"},
    {"name": "Ingreso semanal / Freelance", "kind": Category.Kind.INCOME, "icon": "laptop", "color": "vault"},
    {"name": "Otros ingresos", "kind": Category.Kind.INCOME, "icon": "trending-up", "color": "income"},
]


def seed_user_defaults(user) -> None:
    if not Account.objects.filter(owner=user).exists():
        Account.objects.bulk_create(
            [Account(owner=user, **item) for item in DEFAULT_ACCOUNTS]
        )
    if not Category.objects.filter(owner=user).exists():
        Category.objects.bulk_create(
            [Category(owner=user, **item) for item in DEFAULT_CATEGORIES]
        )
