from django.contrib import admin

from .models import (
    Account,
    Category,
    CategoryBudget,
    MonthlySavingsSnapshot,
    RecurringRule,
    SavingsGoal,
    Transaction,
)


@admin.register(Account)
class AccountAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "account_type", "initial_balance", "credit_limit")
    list_filter = ("account_type",)
    search_fields = ("name", "owner__email")


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "kind", "alert_threshold_pct", "icon", "color")
    list_filter = ("kind",)
    search_fields = ("name", "owner__email")


@admin.register(CategoryBudget)
class CategoryBudgetAdmin(admin.ModelAdmin):
    list_display = ("category", "owner", "year", "month", "amount")
    list_filter = ("year", "month")
    search_fields = ("category__name", "owner__email")


@admin.register(RecurringRule)
class RecurringRuleAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "kind", "amount", "frequency", "due_day", "active")
    list_filter = ("kind", "frequency", "active")
    search_fields = ("name", "owner__email")


@admin.register(SavingsGoal)
class SavingsGoalAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "target_amount", "target_date")
    search_fields = ("name", "owner__email")


@admin.register(MonthlySavingsSnapshot)
class MonthlySavingsSnapshotAdmin(admin.ModelAdmin):
    list_display = (
        "owner",
        "year",
        "month",
        "is_closed",
        "net_saved_month",
        "cumulative_savings",
    )
    list_filter = ("is_closed", "year", "month")
    search_fields = ("owner__email",)


@admin.register(Transaction)
class TransactionAdmin(admin.ModelAdmin):
    list_display = ("date", "owner", "kind", "amount", "account", "category", "recurring_rule", "period")
    list_filter = ("kind", "income_cadence", "date")
    search_fields = ("description", "owner__email")
