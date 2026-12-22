from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AccountViewSet,
    AnalyticsLeaksView,
    BackupJsonView,
    CategoryBudgetViewSet,
    CategoryViewSet,
    CloseMonthSavingsView,
    DashboardView,
    ExportCsvView,
    OperationUndoView,
    RecurringRuleViewSet,
    ReopenMonthSavingsView,
    SavingsGoalViewSet,
    SavingsOverviewView,
    SavingsTransferView,
    TransactionParseView,
    TransactionViewSet,
)

router = DefaultRouter()
router.register("accounts", AccountViewSet, basename="account")
router.register("categories", CategoryViewSet, basename="category")
router.register("budgets", CategoryBudgetViewSet, basename="budget")
router.register("recurring", RecurringRuleViewSet, basename="recurring")
router.register("goals", SavingsGoalViewSet, basename="goal")
router.register("savings/goals", SavingsGoalViewSet, basename="savings-goal")
router.register("transactions", TransactionViewSet, basename="transaction")

urlpatterns = [
    path("dashboard/", DashboardView.as_view(), name="dashboard"),
    path("operations/<uuid:operation_id>/", OperationUndoView.as_view(), name="operation-undo"),
    path("transactions/parse/", TransactionParseView.as_view(), name="transaction-parse"),
    path("savings/overview/", SavingsOverviewView.as_view(), name="savings-overview"),
    path("savings/transfer/", SavingsTransferView.as_view(), name="savings-transfer"),
    path("savings/close-month/", CloseMonthSavingsView.as_view(), name="savings-close-month"),
    path("savings/reopen-month/", ReopenMonthSavingsView.as_view(), name="savings-reopen-month"),
    path("analytics/leaks/", AnalyticsLeaksView.as_view(), name="analytics-leaks"),
    path("export/csv/", ExportCsvView.as_view(), name="export-csv"),
    path("backup/json/", BackupJsonView.as_view(), name="backup-json"),
    path("", include(router.urls)),
]
