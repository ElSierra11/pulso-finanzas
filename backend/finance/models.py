import uuid
from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone


class Account(models.Model):
    class AccountType(models.TextChoices):
        CASH = "cash", "Efectivo"
        BANK = "bank", "Banco"
        WALLET = "wallet", "Billetera"
        CARD = "card", "Tarjeta de crédito"

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="finance_accounts",
    )
    name = models.CharField(max_length=80)
    account_type = models.CharField(
        max_length=16,
        choices=AccountType.choices,
        default=AccountType.CASH,
    )
    initial_balance = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        help_text="Para cuentas operativas: saldo inicial. Para tarjetas (card): deuda inicial positiva.",
    )
    credit_limit = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    cutoff_day = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        validators=[MinValueValidator(1), MaxValueValidator(31)],
    )
    payment_day = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        validators=[MinValueValidator(1), MaxValueValidator(31)],
    )
    icon = models.CharField(max_length=40, default="wallet")
    color = models.CharField(max_length=24, default="brand")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
        indexes = [
            models.Index(fields=["owner", "account_type"]),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.get_account_type_display()})"


class Category(models.Model):
    class Kind(models.TextChoices):
        EXPENSE = "expense", "Gasto"
        INCOME = "income", "Ingreso"

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="finance_categories",
    )
    name = models.CharField(max_length=60)
    kind = models.CharField(max_length=16, choices=Kind.choices)
    alert_threshold_pct = models.PositiveSmallIntegerField(
        default=75,
        validators=[MinValueValidator(1), MaxValueValidator(100)],
        help_text="Umbral porcentual para alerta preventiva (75% por defecto).",
    )
    icon = models.CharField(max_length=40, default="tag")
    color = models.CharField(max_length=24, default="brand")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["kind", "name"]
        indexes = [
            models.Index(fields=["owner", "kind"]),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.kind})"


class CategoryBudget(models.Model):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="category_budgets",
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.CASCADE,
        related_name="budgets",
    )
    year = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(2000), MaxValueValidator(2100)]
    )
    month = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(12)]
    )
    amount = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["category__name"]
        constraints = [
            models.UniqueConstraint(
                fields=["category", "year", "month"],
                name="unique_category_budget_per_month",
            )
        ]
        indexes = [
            models.Index(fields=["owner", "year", "month"]),
        ]

    def __str__(self) -> str:
        return f"Budget<{self.category.name} {self.year}-{self.month:02d}: {self.amount}>"


class RecurringRule(models.Model):
    class Kind(models.TextChoices):
        EXPENSE = "expense", "Gasto fijo"
        INCOME = "income", "Ingreso recurrente"

    class Frequency(models.TextChoices):
        MONTHLY = "monthly", "Mensual"
        WEEKLY = "weekly", "Semanal"
        BIWEEKLY = "biweekly", "Quincenal"

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="recurring_rules",
    )
    name = models.CharField(max_length=100)
    kind = models.CharField(
        max_length=16,
        choices=Kind.choices,
        default=Kind.EXPENSE,
    )
    amount = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    frequency = models.CharField(
        max_length=16,
        choices=Frequency.choices,
        default=Frequency.MONTHLY,
    )
    start_date = models.DateField(default=timezone.localdate)
    due_day = models.PositiveSmallIntegerField(
        default=1,
        validators=[MinValueValidator(1), MaxValueValidator(31)],
    )
    account = models.ForeignKey(
        Account,
        on_delete=models.PROTECT,
        related_name="recurring_rules",
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="recurring_rules",
    )
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["kind", "due_day", "name"]
        indexes = [
            models.Index(fields=["owner", "active", "kind"]),
        ]

    def __str__(self) -> str:
        return f"Recurring<{self.name} ({self.frequency}): {self.amount}>"


class SavingsGoal(models.Model):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="savings_goals",
    )
    name = models.CharField(max_length=80)
    icon = models.CharField(max_length=40, default="target")
    color = models.CharField(max_length=24, default="vault")
    target_amount = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    target_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
        indexes = [
            models.Index(fields=["owner"]),
        ]

    def __str__(self) -> str:
        return f"Meta<{self.name}>"


class MonthlySavingsSnapshot(models.Model):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="savings_snapshots",
    )
    year = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(2000), MaxValueValidator(2100)]
    )
    month = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(12)]
    )
    is_closed = models.BooleanField(default=False)
    total_income = models.DecimalField(
        max_digits=14, decimal_places=2, default=Decimal("0.00")
    )
    total_expense = models.DecimalField(
        max_digits=14, decimal_places=2, default=Decimal("0.00")
    )
    net_saved_month = models.DecimalField(
        max_digits=14, decimal_places=2, default=Decimal("0.00")
    )
    cumulative_savings = models.DecimalField(
        max_digits=14, decimal_places=2, default=Decimal("0.00")
    )
    closing_transaction = models.ForeignKey(
        "Transaction",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="closed_month_snapshots",
    )
    closed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["year", "month"]
        constraints = [
            models.UniqueConstraint(
                fields=["owner", "year", "month"],
                name="unique_monthly_savings_snapshot_per_user",
            )
        ]
        indexes = [
            models.Index(fields=["owner", "year", "month"]),
            models.Index(fields=["owner", "is_closed"]),
        ]

    def __str__(self) -> str:
        state = "cerrado" if self.is_closed else "abierto"
        return f"Snapshot<{self.year}-{self.month:02d} {state}: {self.cumulative_savings}>"


class Transaction(models.Model):
    class Kind(models.TextChoices):
        EXPENSE = "expense", "Gasto"
        INCOME = "income", "Ingreso"
        TRANSFER = "transfer", "Transferencia"
        SAVINGS_IN = "savings_in", "Aporte a ahorro"
        SAVINGS_OUT = "savings_out", "Retiro de ahorro"

    class IncomeCadence(models.TextChoices):
        MONTHLY = "monthly", "Mensual"
        WEEKLY = "weekly", "Semanal"
        WEEKEND = "weekend", "Fin de semana"
        OCCASIONAL = "occasional", "Ocasional"

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="finance_transactions",
    )
    kind = models.CharField(max_length=16, choices=Kind.choices)
    amount = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    date = models.DateField(default=timezone.localdate)
    income_cadence = models.CharField(
        max_length=16,
        choices=IncomeCadence.choices,
        blank=True,
        default="",
    )
    account = models.ForeignKey(
        Account,
        on_delete=models.PROTECT,
        related_name="transactions",
    )
    to_account = models.ForeignKey(
        Account,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="incoming_transfers",
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="transactions",
    )
    goal = models.ForeignKey(
        SavingsGoal,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="transactions",
    )
    recurring_rule = models.ForeignKey(
        RecurringRule,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="transactions",
    )
    period = models.CharField(max_length=16, blank=True, default="")
    operation_id = models.UUIDField(default=uuid.uuid4, db_index=True)
    description = models.CharField(max_length=240, blank=True, default="")
    needs_review = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["owner", "-date", "-id"]),
            models.Index(fields=["owner", "kind", "date"]),
            models.Index(fields=["owner", "recurring_rule", "period"]),
        ]

    def __str__(self) -> str:
        return f"{self.kind} {self.amount} ({self.date})"
