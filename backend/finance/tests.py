from datetime import date
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from finance.models import (
    Account,
    Category,
    CategoryBudget,
    MonthlySavingsSnapshot,
    RecurringRule,
    SavingsGoal,
    Transaction,
)

User = get_user_model()


class BaseAuthMixin:
    def _register_user(self, email: str, password: str = "PulsoSeguro2026!", name: str = "Usuario"):
        client = APIClient(enforce_csrf_checks=True)
        csrf_resp = client.get(reverse("auth-csrf"))
        csrf_token = csrf_resp.data["csrfToken"]

        resp = client.post(
            reverse("auth-register"),
            {"name": name, "email": email, "password": password},
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.data)
        access = resp.data["access"]
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        user = User.objects.get(email=email)
        return client, user, resp


class AuthAndPreferencesTests(BaseAuthMixin, TestCase):
    def test_register_seeds_accounts_categories_and_sets_httponly_refresh_cookie(self):
        client, user, resp = self._register_user("ana@pulso.app", name="Ana")
        self.assertIn("access", resp.data)
        self.assertIn(settings.JWT_REFRESH_COOKIE_NAME, resp.cookies)
        cookie = resp.cookies[settings.JWT_REFRESH_COOKIE_NAME]
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["path"], settings.JWT_COOKIE_PATH)

        # Base accounts and categories seeded automatically
        self.assertGreaterEqual(Account.objects.filter(owner=user).count(), 4)
        self.assertGreaterEqual(Category.objects.filter(owner=user).count(), 10)

        # Persist Aurora theme preference per user
        patch_resp = client.patch(
            reverse("auth-me"),
            {"preferences": {"theme": "light", "currency": "COP"}},
            format="json",
        )
        self.assertEqual(patch_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_resp.data["preferences"]["theme"], "light")

        me_resp = client.get(reverse("auth-me"))
        self.assertEqual(me_resp.data["preferences"]["theme"], "light")

    def test_refresh_rotates_blacklists_and_enforces_csrf_and_logout(self):
        client, _, reg_resp = self._register_user("carlos@pulso.app", name="Carlos")
        first_refresh = reg_resp.cookies[settings.JWT_REFRESH_COOKIE_NAME].value

        # Without CSRF token -> 403
        no_csrf = client.post(reverse("auth-refresh"))
        self.assertEqual(no_csrf.status_code, status.HTTP_403_FORBIDDEN)

        # With CSRF token -> 200 and rotated cookie
        csrf_token = client.get(reverse("auth-csrf")).data["csrfToken"]
        refreshed = client.post(reverse("auth-refresh"), HTTP_X_CSRFTOKEN=csrf_token)
        self.assertEqual(refreshed.status_code, status.HTTP_200_OK)
        self.assertIn("access", refreshed.data)
        second_refresh = refreshed.cookies[settings.JWT_REFRESH_COOKIE_NAME].value
        self.assertNotEqual(first_refresh, second_refresh)

        # Replaying blacklisted first_refresh must fail with 401
        replay_client = APIClient(enforce_csrf_checks=True)
        replay_csrf = replay_client.get(reverse("auth-csrf")).data["csrfToken"]
        replay_client.cookies[settings.JWT_REFRESH_COOKIE_NAME] = first_refresh
        replay_resp = replay_client.post(reverse("auth-refresh"), HTTP_X_CSRFTOKEN=replay_csrf)
        self.assertEqual(replay_resp.status_code, status.HTTP_401_UNAUTHORIZED)

        # Logout revokes active refresh cookie
        logout_csrf = client.get(reverse("auth-csrf")).data["csrfToken"]
        logout_resp = client.post(reverse("auth-logout"), HTTP_X_CSRFTOKEN=logout_csrf)
        self.assertEqual(logout_resp.status_code, status.HTTP_200_OK)
        after_logout = client.post(reverse("auth-refresh"), HTTP_X_CSRFTOKEN=logout_csrf)
        self.assertEqual(after_logout.status_code, status.HTTP_401_UNAUTHORIZED)


class BalancesAndMoneyRulesTests(BaseAuthMixin, TestCase):
    def setUp(self):
        self.client, self.user, _ = self._register_user("alejo@pulso.app", name="Alejo")
        # Clear seeded accounts to test exact known balances
        Account.objects.filter(owner=self.user).delete()

        self.cash = Account.objects.create(
            owner=self.user,
            name="Efectivo",
            account_type=Account.AccountType.CASH,
            initial_balance=Decimal("100000.00"),
            icon="banknote",
            color="income",
        )
        self.bank = Account.objects.create(
            owner=self.user,
            name="Banco",
            account_type=Account.AccountType.BANK,
            initial_balance=Decimal("500000.00"),
            icon="landmark",
            color="brand",
        )
        self.card = Account.objects.create(
            owner=self.user,
            name="Visa",
            account_type=Account.AccountType.CARD,
            initial_balance=Decimal("200000.00"),  # deuda inicial positiva
            credit_limit=Decimal("3000000.00"),
            cutoff_day=15,
            payment_day=30,
            icon="credit-card",
            color="danger",
        )
        self.cat_food = Category.objects.filter(owner=self.user, kind=Category.Kind.EXPENSE).first()
        self.cat_income = Category.objects.filter(owner=self.user, kind=Category.Kind.INCOME).first()
        self.goal = SavingsGoal.objects.create(
            owner=self.user,
            name="Fondo de emergencia",
            icon="shield",
            color="vault",
            target_amount=Decimal("1000000.00"),
        )

    def test_balances_card_debt_transfers_savings_and_disponible_real(self):
        # 1. Weekend income to bank: +400,000 -> bank=900,000
        r1 = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "income",
                "amount": "400000.00",
                "date": "2026-12-05",
                "income_cadence": "weekend",
                "account": self.bank.id,
                "category": self.cat_income.id,
                "description": "Turno fin de semana",
            },
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)

        # 2. Credit card purchase: +150,000 expense -> card debt=350,000
        r2 = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "expense",
                "amount": "150000.00",
                "date": "2026-12-06",
                "account": self.card.id,
                "category": self.cat_food.id,
                "description": "Mercado con tarjeta",
            },
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_201_CREATED)

        # 3. Paying credit card via transfer from bank -> bank=800,000, card debt=250,000 (NOT an expense!)
        r3 = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "transfer",
                "amount": "100000.00",
                "date": "2026-12-10",
                "account": self.bank.id,
                "to_account": self.card.id,
                "description": "Abono tarjeta Visa",
            },
            format="json",
        )
        self.assertEqual(r3.status_code, status.HTTP_201_CREATED)

        # 4. Transfer between operational accounts (bank -> cash 50,000): bank=750,000, cash=150,000
        r4 = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "transfer",
                "amount": "50000.00",
                "date": "2026-12-11",
                "account": self.bank.id,
                "to_account": self.cash.id,
                "description": "Retiro cajero",
            },
            format="json",
        )
        self.assertEqual(r4.status_code, status.HTTP_201_CREATED)

        # 5. Savings deposit (apartado): +250,000 linked to goal
        # Must NOT reduce bank balance (still 750,000), MUST reduce Disponible Real and increase goal progress (25%)
        r5 = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "savings_in",
                "amount": "250000.00",
                "date": "2026-12-12",
                "account": self.bank.id,
                "goal": self.goal.id,
                "description": "Apartado emergencia",
            },
            format="json",
        )
        self.assertEqual(r5.status_code, status.HTTP_201_CREATED)

        # Verify accounts endpoint balances
        acc_resp = self.client.get(reverse("account-list"))
        self.assertEqual(acc_resp.status_code, status.HTTP_200_OK)
        by_id = {row["id"]: Decimal(row["current_balance"]) for row in acc_resp.data}
        self.assertEqual(by_id[self.cash.id], Decimal("150000.00"))
        self.assertEqual(by_id[self.bank.id], Decimal("750000.00"))
        self.assertEqual(by_id[self.card.id], Decimal("250000.00"))

        # Verify Dashboard totals, Disponible Real, % ahorrado and goal progress
        dash = self.client.get(reverse("dashboard"), {"year": 2026, "month": 12})
        self.assertEqual(dash.status_code, status.HTTP_200_OK)
        data = dash.data

        # Operational = 150k + 750k = 900k; Card debt = 250k; Cumulative savings = 250k
        # Disponible Real = 900k - 250k - 250k = 400k
        self.assertEqual(Decimal(data["operational_total"]), Decimal("900000.00"))
        self.assertEqual(Decimal(data["card_debt_total"]), Decimal("250000.00"))
        self.assertEqual(Decimal(data["cumulative_savings"]), Decimal("250000.00"))
        self.assertEqual(Decimal(data["disponible_real"]), Decimal("400000.00"))

        # Transfers are NOT counted as income or expense:
        # Month income = 400k, Month expense = 150k, % ahorrado = (250k / 400k) * 100 = 62.5%
        self.assertEqual(Decimal(data["periods"]["month"]["income"]), Decimal("400000.00"))
        self.assertEqual(Decimal(data["periods"]["month"]["expense"]), Decimal("150000.00"))
        self.assertEqual(data["month_savings_rate_pct"], "62.5")

        # Monthly summary series last item (Dec 2026) has savings_rate_pct = "62.5"
        dec_row = data["monthly_summary"][-1]
        self.assertEqual(dec_row["month"], 12)
        self.assertEqual(dec_row["savings_rate_pct"], "62.5")

        # Goal progress computed from transactions = 250k / 1M = 25.0%
        self.assertEqual(len(data["goals"]), 1)
        g = data["goals"][0]
        self.assertEqual(Decimal(g["current_amount"]), Decimal("250000.00"))
        self.assertEqual(g["progress_pct"], "25.0")

    def test_critical_toast_alerts_for_insufficient_balance_and_negative_disponible_real(self):
        # Spend 150,000 from Cash (initial 100,000) -> Cash becomes -50,000 (allowed, critical Toast!)
        # Global Disponible Real = (-50k + 500k) - 200k = +250k (still positive)
        r_acc = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "expense",
                "amount": "150000.00",
                "date": "2026-12-15",
                "account": self.cash.id,
                "category": self.cat_food.id,
                "description": "Gasto mayor al efectivo",
            },
            format="json",
        )
        self.assertEqual(r_acc.status_code, status.HTTP_201_CREATED)
        codes_1 = [a["code"] for a in r_acc.data["alerts"]]
        levels_1 = {a["code"]: a["level"] for a in r_acc.data["alerts"]}
        self.assertIn("insufficient_account_balance", codes_1)
        self.assertEqual(levels_1["insufficient_account_balance"], "danger")
        self.assertNotIn("negative_disponible_real", codes_1)

        # Now spend 300,000 on credit card -> Disponible Real becomes 250k - 300k = -50,000 (critical Toast!)
        r_global = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "expense",
                "amount": "300000.00",
                "date": "2026-12-16",
                "account": self.card.id,
                "category": self.cat_food.id,
                "description": "Compra que deja disponible negativo",
            },
            format="json",
        )
        self.assertEqual(r_global.status_code, status.HTTP_201_CREATED)
        codes_2 = [a["code"] for a in r_global.data["alerts"]]
        self.assertIn("negative_disponible_real", codes_2)

    def test_savings_goal_progress_withdrawal_and_overwithdrawal_protection(self):
        # Deposit 400,000 to goal (40%)
        r_in = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "savings_in",
                "amount": "400000.00",
                "date": "2026-12-08",
                "account": self.bank.id,
                "goal": self.goal.id,
                "description": "Primer aporte",
            },
            format="json",
        )
        self.assertEqual(r_in.status_code, status.HTTP_201_CREATED)

        # Withdraw 150,000 from goal -> net 250,000 (25.0%)
        r_out = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "savings_out",
                "amount": "150000.00",
                "date": "2026-12-09",
                "account": self.bank.id,
                "goal": self.goal.id,
                "description": "Retiro parcial",
            },
            format="json",
        )
        self.assertEqual(r_out.status_code, status.HTTP_201_CREATED)

        goals_resp = self.client.get(reverse("goal-list"))
        self.assertEqual(goals_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(goals_resp.data[0]["current_amount"]), Decimal("250000.00"))
        self.assertEqual(goals_resp.data[0]["progress_pct"], "25.0")

        # Cannot withdraw more than cumulative savings (250k)
        r_fail = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "savings_out",
                "amount": "300000.00",
                "date": "2026-12-10",
                "account": self.bank.id,
                "goal": self.goal.id,
            },
            format="json",
        )
        self.assertEqual(r_fail.status_code, status.HTTP_400_BAD_REQUEST)

    def test_monthly_summary_savings_rate_handles_zero_income_and_negative_flow(self):
        # Month with only expenses (0 income) -> savings_rate_pct is None
        self.client.post(
            reverse("transaction-list"),
            {
                "kind": "expense",
                "amount": "80000.00",
                "date": "2026-11-12",
                "account": self.bank.id,
                "category": self.cat_food.id,
            },
            format="json",
        )
        # Month with expenses > income -> negative % ahorrado
        self.client.post(
            reverse("transaction-list"),
            {
                "kind": "income",
                "amount": "200000.00",
                "date": "2026-12-03",
                "income_cadence": "weekly",
                "account": self.bank.id,
                "category": self.cat_income.id,
            },
            format="json",
        )
        self.client.post(
            reverse("transaction-list"),
            {
                "kind": "expense",
                "amount": "250000.00",
                "date": "2026-12-04",
                "account": self.bank.id,
                "category": self.cat_food.id,
            },
            format="json",
        )

        dash = self.client.get(reverse("dashboard"), {"year": 2026, "month": 12})
        self.assertEqual(dash.status_code, status.HTTP_200_OK)
        by_month = {(r["year"], r["month"]): r for r in dash.data["monthly_summary"]}
        self.assertIsNone(by_month[(2026, 11)]["savings_rate_pct"])
        self.assertEqual(by_month[(2026, 12)]["savings_rate_pct"], "-25.0")


class UserIsolationTests(BaseAuthMixin, TestCase):
    def setUp(self):
        self.client_a, self.user_a, _ = self._register_user("usuario_a@pulso.app", name="Usuario A")
        self.client_b, self.user_b, _ = self._register_user("usuario_b@pulso.app", name="Usuario B")

        self.acc_a = Account.objects.filter(owner=self.user_a, account_type=Account.AccountType.BANK).first()
        self.acc_b = Account.objects.filter(owner=self.user_b, account_type=Account.AccountType.BANK).first()
        self.cat_a = Category.objects.filter(owner=self.user_a, kind=Category.Kind.EXPENSE).first()
        self.cat_b = Category.objects.filter(owner=self.user_b, kind=Category.Kind.EXPENSE).first()
        self.goal_a = SavingsGoal.objects.create(
            owner=self.user_a,
            name="Meta secreta A",
            target_amount=Decimal("500000.00"),
        )
        self.tx_a = Transaction.objects.create(
            owner=self.user_a,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("90000.00"),
            date=date(2026, 12, 10),
            account=self.acc_a,
            category=self.cat_a,
            description="Movimiento privado A",
        )

    def test_user_b_cannot_read_update_or_delete_user_a_resources(self):
        # Accounts isolation
        self.assertEqual(
            self.client_b.get(reverse("account-detail", args=[self.acc_a.id])).status_code,
            status.HTTP_404_NOT_FOUND,
        )
        self.assertEqual(
            self.client_b.patch(reverse("account-detail", args=[self.acc_a.id]), {"name": "Hack"}, format="json").status_code,
            status.HTTP_404_NOT_FOUND,
        )
        self.assertEqual(
            self.client_b.delete(reverse("account-detail", args=[self.acc_a.id])).status_code,
            status.HTTP_404_NOT_FOUND,
        )

        # Categories isolation
        self.assertEqual(
            self.client_b.get(reverse("category-detail", args=[self.cat_a.id])).status_code,
            status.HTTP_404_NOT_FOUND,
        )

        # Goals isolation
        self.assertEqual(
            self.client_b.get(reverse("goal-detail", args=[self.goal_a.id])).status_code,
            status.HTTP_404_NOT_FOUND,
        )

        # Transactions isolation (list & detail)
        tx_list_b = self.client_b.get(reverse("transaction-list"))
        self.assertEqual(tx_list_b.status_code, status.HTTP_200_OK)
        self.assertEqual(len(tx_list_b.data), 0)
        self.assertEqual(
            self.client_b.get(reverse("transaction-detail", args=[self.tx_a.id])).status_code,
            status.HTTP_404_NOT_FOUND,
        )
        self.assertEqual(
            self.client_b.delete(reverse("transaction-detail", args=[self.tx_a.id])).status_code,
            status.HTTP_404_NOT_FOUND,
        )

    def test_user_b_cannot_reference_user_a_account_category_or_goal_in_transaction(self):
        # Cross-user account
        r1 = self.client_b.post(
            reverse("transaction-list"),
            {
                "kind": "expense",
                "amount": "10000.00",
                "date": "2026-12-10",
                "account": self.acc_a.id,
                "category": self.cat_b.id,
            },
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_400_BAD_REQUEST)

        # Cross-user to_account
        r2 = self.client_b.post(
            reverse("transaction-list"),
            {
                "kind": "transfer",
                "amount": "10000.00",
                "date": "2026-12-10",
                "account": self.acc_b.id,
                "to_account": self.acc_a.id,
            },
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_400_BAD_REQUEST)

        # Cross-user category
        r3 = self.client_b.post(
            reverse("transaction-list"),
            {
                "kind": "expense",
                "amount": "10000.00",
                "date": "2026-12-10",
                "account": self.acc_b.id,
                "category": self.cat_a.id,
            },
            format="json",
        )
        self.assertEqual(r3.status_code, status.HTTP_400_BAD_REQUEST)

        # Cross-user goal
        r4 = self.client_b.post(
            reverse("transaction-list"),
            {
                "kind": "savings_in",
                "amount": "10000.00",
                "date": "2026-12-10",
                "account": self.acc_b.id,
                "goal": self.goal_a.id,
            },
            format="json",
        )
        self.assertEqual(r4.status_code, status.HTTP_400_BAD_REQUEST)

    def test_dashboard_is_strictly_scoped_per_user(self):
        dash_b = self.client_b.get(reverse("dashboard"), {"year": 2026, "month": 12})
        self.assertEqual(dash_b.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(dash_b.data["periods"]["month"]["expense"]), Decimal("0.00"))
        self.assertEqual(len(dash_b.data["goals"]), 0)


class Phase2BudgetsRecurringAndUndoTests(BaseAuthMixin, TestCase):
    def setUp(self):
        self.client, self.user, _ = self._register_user("fase2@pulso.app", name="Fase2")
        Account.objects.filter(owner=self.user).delete()

        self.bank = Account.objects.create(
            owner=self.user,
            name="Banco Principal",
            account_type=Account.AccountType.BANK,
            initial_balance=Decimal("1000000.00"),
            icon="landmark",
            color="brand",
        )
        self.cat_food = Category.objects.filter(
            owner=self.user, kind=Category.Kind.EXPENSE
        ).first()
        self.cat_income = Category.objects.filter(
            owner=self.user, kind=Category.Kind.INCOME
        ).first()
        self.goal = SavingsGoal.objects.create(
            owner=self.user,
            name="Viaje",
            icon="plane",
            color="vault",
            target_amount=Decimal("1000000.00"),
        )

    def test_budget_75_warning_100_critical_and_next_month_autocopy(self):
        # Create $100,000 budget in Dec 2026 (default threshold 75%)
        b_resp = self.client.post(
            reverse("budget-list"),
            {
                "category": self.cat_food.id,
                "year": 2026,
                "month": 12,
                "amount": "100000.00",
            },
            format="json",
        )
        self.assertEqual(b_resp.status_code, status.HTTP_201_CREATED)

        # 50% spent -> normal, no budget alert
        r1 = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "expense",
                "amount": "50000.00",
                "date": "2026-12-02",
                "account": self.bank.id,
                "category": self.cat_food.id,
            },
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)
        codes_1 = [a["code"] for a in r1.data["alerts"]]
        self.assertNotIn("budget_threshold_warning", codes_1)
        self.assertNotIn("budget_exceeded", codes_1)

        # +25,000 -> 75% spent -> warning alert
        r2 = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "expense",
                "amount": "25000.00",
                "date": "2026-12-05",
                "account": self.bank.id,
                "category": self.cat_food.id,
            },
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_201_CREATED)
        alerts_2 = {a["code"]: a["level"] for a in r2.data["alerts"]}
        self.assertEqual(alerts_2.get("budget_threshold_warning"), "warning")

        # +25,000 -> 100% spent -> critical danger alert
        r3 = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "expense",
                "amount": "25000.00",
                "date": "2026-12-08",
                "account": self.bank.id,
                "category": self.cat_food.id,
            },
            format="json",
        )
        self.assertEqual(r3.status_code, status.HTTP_201_CREATED)
        alerts_3 = {a["code"]: a["level"] for a in r3.data["alerts"]}
        self.assertEqual(alerts_3.get("budget_exceeded"), "danger")

        # Next month (Jan 2027) automatically copies Dec 2026 budget
        jan_resp = self.client.get(reverse("budget-list"), {"year": 2027, "month": 1})
        self.assertEqual(jan_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(jan_resp.data["budgets"]), 1)
        self.assertEqual(Decimal(jan_resp.data["budgets"][0]["amount"]), Decimal("100000.00"))
        self.assertEqual(jan_resp.data["budgets"][0]["status"], "normal")

    def test_low_disponible_real_warning_threshold(self):
        # Set minimum Disponible Real threshold to $800,000
        self.client.patch(
            reverse("auth-me"),
            {"preferences": {"min_available_threshold": "800000.00"}},
            format="json",
        )
        # Spend 250,000 -> Disponible Real = 750,000 (> 0, < 800,000) -> warning Toast
        r = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "expense",
                "amount": "250000.00",
                "date": "2026-12-10",
                "account": self.bank.id,
                "category": self.cat_food.id,
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)
        alerts = {a["code"]: a["level"] for a in r.data["alerts"]}
        self.assertEqual(alerts.get("low_disponible_real"), "warning")

    def test_recurring_fixed_expense_affects_disponible_real_without_double_counting(self):
        # Fixed monthly rent $400,000 starting Dec 1, 2026
        rule_resp = self.client.post(
            reverse("recurring-list"),
            {
                "name": "Arriendo",
                "kind": "expense",
                "amount": "400000.00",
                "frequency": "monthly",
                "start_date": "2026-12-01",
                "due_day": 5,
                "account": self.bank.id,
                "category": self.cat_food.id,
                "active": True,
            },
            format="json",
        )
        self.assertEqual(rule_resp.status_code, status.HTTP_201_CREATED)
        rule_id = rule_resp.data["id"]

        # Before paying: Bank = 1,000,000, Pending fixed = 400,000 -> Disponible Real = 600,000
        dash_before = self.client.get(reverse("dashboard"), {"year": 2026, "month": 12}).data
        self.assertEqual(Decimal(dash_before["pending_fixed_expenses"]), Decimal("400000.00"))
        self.assertEqual(Decimal(dash_before["disponible_real"]), Decimal("600000.00"))

        # Log recurring payment in 1 click
        log_resp = self.client.post(
            reverse("recurring-log-occurrence", args=[rule_id]),
            {"year": 2026, "month": 12, "period": "2026-12"},
            format="json",
        )
        self.assertEqual(log_resp.status_code, status.HTTP_201_CREATED)

        # After paying: Bank = 600,000, Pending fixed = 0 -> Disponible Real STILL 600,000!
        dash_after = self.client.get(reverse("dashboard"), {"year": 2026, "month": 12}).data
        self.assertEqual(Decimal(dash_after["operational_total"]), Decimal("600000.00"))
        self.assertEqual(Decimal(dash_after["pending_fixed_expenses"]), Decimal("0.00"))
        self.assertEqual(Decimal(dash_after["disponible_real"]), Decimal("600000.00"))

        # Duplicate log for same period must be rejected
        dup_resp = self.client.post(
            reverse("recurring-log-occurrence", args=[rule_id]),
            {"year": 2026, "month": 12, "period": "2026-12"},
            format="json",
        )
        self.assertEqual(dup_resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_atomic_auto_save_on_income_and_undo_reverts_both_transactions(self):
        # Weekend income $500,000 with 20% auto-save ($100,000) into goal "Viaje"
        resp = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "income",
                "amount": "500000.00",
                "date": "2026-12-12",
                "income_cadence": "weekend",
                "account": self.bank.id,
                "category": self.cat_income.id,
                "description": "Evento sábado",
                "auto_save_pct": 20,
                "auto_save_goal": self.goal.id,
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        op_id = resp.data["operation_id"]
        self.assertEqual(Decimal(resp.data["auto_saved_amount"]), Decimal("100000.00"))
        self.assertEqual(Transaction.objects.filter(owner=self.user, operation_id=op_id).count(), 2)

        # Verify balances & goal progress updated
        dash_mid = self.client.get(reverse("dashboard"), {"year": 2026, "month": 12}).data
        self.assertEqual(Decimal(dash_mid["operational_total"]), Decimal("1500000.00"))
        self.assertEqual(Decimal(dash_mid["cumulative_savings"]), Decimal("100000.00"))
        self.assertEqual(Decimal(dash_mid["disponible_real"]), Decimal("1400000.00"))
        self.assertEqual(dash_mid["goals"][0]["progress_pct"], "10.0")

        # Undo via DELETE /api/v1/operations/{operation_id}/ reverts BOTH income and auto-save!
        undo_resp = self.client.delete(reverse("operation-undo", args=[op_id]))
        self.assertEqual(undo_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(undo_resp.data["reverted_count"], 2)
        self.assertEqual(Transaction.objects.filter(owner=self.user, operation_id=op_id).count(), 0)

        # Everything restored to exact initial state
        dash_reverted = self.client.get(reverse("dashboard"), {"year": 2026, "month": 12}).data
        self.assertEqual(Decimal(dash_reverted["operational_total"]), Decimal("1000000.00"))
        self.assertEqual(Decimal(dash_reverted["cumulative_savings"]), Decimal("0.00"))
        self.assertEqual(Decimal(dash_reverted["disponible_real"]), Decimal("1000000.00"))
        self.assertEqual(dash_reverted["goals"][0]["progress_pct"], "0.0")

    def test_phase2_isolation_between_users(self):
        client_other, _, _ = self._register_user("otro_f2@pulso.app", name="Otro")
        budget = CategoryBudget.objects.create(
            owner=self.user, category=self.cat_food, year=2026, month=12, amount=Decimal("100000.00")
        )
        rule = RecurringRule.objects.create(
            owner=self.user, name="Internet", kind="expense", amount=Decimal("90000.00"),
            frequency="monthly", start_date=date(2026, 12, 1), due_day=10, account=self.bank,
        )
        tx = Transaction.objects.create(
            owner=self.user, kind="expense", amount=Decimal("20000.00"), date=date(2026, 12, 10), account=self.bank
        )

        self.assertEqual(client_other.delete(reverse("budget-detail", args=[budget.id])).status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(client_other.post(reverse("recurring-log-occurrence", args=[rule.id]), format="json").status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(client_other.delete(reverse("operation-undo", args=[tx.operation_id])).status_code, status.HTTP_404_NOT_FOUND)


class Phase3SavingsVaultAndCascadeTests(BaseAuthMixin, TestCase):
    def setUp(self):
        self.client, self.user, _ = self._register_user("fase3@pulso.app", name="Fase3")
        Account.objects.filter(owner=self.user).delete()

        self.bank = Account.objects.create(
            owner=self.user,
            name="Banco",
            account_type=Account.AccountType.BANK,
            initial_balance=Decimal("2000000.00"),
            icon="landmark",
            color="brand",
        )
        self.cat_exp = Category.objects.filter(owner=self.user, kind=Category.Kind.EXPENSE).first()
        self.cat_inc = Category.objects.filter(owner=self.user, kind=Category.Kind.INCOME).first()
        self.goal = SavingsGoal.objects.create(
            owner=self.user,
            name="Fondo Emergencia",
            icon="shield",
            color="vault",
            target_amount=Decimal("500000.00"),
        )

    def _add_tx(self, kind, amount, dt, **extra):
        payload = {
            "kind": kind,
            "amount": str(amount),
            "date": dt,
            "account": self.bank.id,
            **extra,
        }
        return self.client.post(reverse("transaction-list"), payload, format="json")

    def test_close_reopen_and_reclose_never_duplicates_savings(self):
        # Oct 2026: income 1,000,000, expense 600,000, manual savings_in 100,000
        # Suggested surplus = 1,000,000 - 600,000 - 100,000 = 300,000
        self._add_tx("income", "1000000.00", "2026-10-05", category=self.cat_inc.id)
        self._add_tx("expense", "600000.00", "2026-10-10", category=self.cat_exp.id)
        self._add_tx("savings_in", "100000.00", "2026-10-15")

        ov1 = self.client.get(reverse("savings-overview"), {"year": 2026, "month": 10}).data
        self.assertEqual(Decimal(ov1["selected_month"]["suggested_surplus"]), Decimal("300000.00"))
        self.assertFalse(ov1["selected_month"]["is_closed"])

        # Close Oct 2026 with suggested surplus (300,000) -> total saved in Oct = 400,000
        c1 = self.client.post(
            reverse("savings-close-month"),
            {"year": 2026, "month": 10},
            format="json",
        )
        self.assertEqual(c1.status_code, status.HTTP_200_OK)
        self.assertTrue(c1.data["overview"]["selected_month"]["is_closed"])
        self.assertEqual(Decimal(c1.data["overview"]["cumulative_savings"]), Decimal("400000.00"))

        # Closing an already closed month must be rejected
        c_dup = self.client.post(
            reverse("savings-close-month"),
            {"year": 2026, "month": 10},
            format="json",
        )
        self.assertEqual(c_dup.status_code, status.HTTP_400_BAD_REQUEST)

        # Reopen Oct (default reverts closing deposit, keeps manual 100k)
        ro1 = self.client.post(
            reverse("savings-reopen-month"),
            {"year": 2026, "month": 10},
            format="json",
        )
        self.assertEqual(ro1.status_code, status.HTTP_200_OK)
        self.assertFalse(ro1.data["overview"]["selected_month"]["is_closed"])
        self.assertEqual(Decimal(ro1.data["overview"]["cumulative_savings"]), Decimal("100000.00"))
        self.assertEqual(Decimal(ro1.data["overview"]["selected_month"]["suggested_surplus"]), Decimal("300000.00"))

        # Re-close Oct -> still exact 400,000 (ZERO duplication!)
        c2 = self.client.post(
            reverse("savings-close-month"),
            {"year": 2026, "month": 10},
            format="json",
        )
        self.assertEqual(c2.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(c2.data["overview"]["cumulative_savings"]), Decimal("400000.00"))

        # Reopen keeping closing deposit -> suggested_surplus becomes 0 -> re-close STILL 400,000!
        ro2 = self.client.post(
            reverse("savings-reopen-month"),
            {"year": 2026, "month": 10, "revert_closing_deposit": False},
            format="json",
        )
        self.assertEqual(ro2.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(ro2.data["overview"]["selected_month"]["suggested_surplus"]), Decimal("0.00"))

        c3 = self.client.post(
            reverse("savings-close-month"),
            {"year": 2026, "month": 10},
            format="json",
        )
        self.assertEqual(c3.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(c3.data["overview"]["cumulative_savings"]), Decimal("400000.00"))

    def test_closed_month_blocks_create_edit_delete_and_undo(self):
        tx_resp = self._add_tx("expense", "50000.00", "2026-11-10", category=self.cat_exp.id)
        tx_id = tx_resp.data["transaction"]["id"]
        op_id = tx_resp.data["operation_id"]

        # Close Nov 2026
        close_resp = self.client.post(
            reverse("savings-close-month"),
            {"year": 2026, "month": 11, "deposit_amount": "0.00"},
            format="json",
        )
        self.assertEqual(close_resp.status_code, status.HTTP_200_OK)

        # Create in closed month -> 400
        self.assertEqual(
            self._add_tx("expense", "20000.00", "2026-11-15", category=self.cat_exp.id).status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        # Update in closed month -> 400
        self.assertEqual(
            self.client.patch(
                reverse("transaction-detail", args=[tx_id]),
                {"amount": "60000.00"},
                format="json",
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        # Delete in closed month -> 400
        self.assertEqual(
            self.client.delete(reverse("transaction-detail", args=[tx_id])).status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        # Undo in closed month -> 400
        self.assertEqual(
            self.client.delete(reverse("operation-undo", args=[op_id])).status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Reopen -> editing succeeds
        self.client.post(reverse("savings-reopen-month"), {"year": 2026, "month": 11}, format="json")
        self.assertEqual(
            self.client.patch(
                reverse("transaction-detail", args=[tx_id]),
                {"amount": "60000.00"},
                format="json",
            ).status_code,
            status.HTTP_200_OK,
        )

    def test_reopen_and_edit_earlier_month_recalculates_subsequent_closed_months_in_cascade(self):
        # Oct: +1,000,000 - 600,000 -> close +400,000 (cum 400k)
        self._add_tx("income", "1000000.00", "2026-10-05", category=self.cat_inc.id)
        self._add_tx("expense", "600000.00", "2026-10-08", category=self.cat_exp.id)
        self.client.post(reverse("savings-close-month"), {"year": 2026, "month": 10}, format="json")

        # Nov: +800,000 - 550,000 -> close +250,000 (cum 650k)
        self._add_tx("income", "800000.00", "2026-11-05", category=self.cat_inc.id)
        self._add_tx("expense", "550000.00", "2026-11-08", category=self.cat_exp.id)
        self.client.post(reverse("savings-close-month"), {"year": 2026, "month": 11}, format="json")

        # Dec: +700,000 - 550,000 -> close +150,000 (cum 800k)
        self._add_tx("income", "700000.00", "2026-12-05", category=self.cat_inc.id)
        self._add_tx("expense", "550000.00", "2026-12-08", category=self.cat_exp.id)
        self.client.post(reverse("savings-close-month"), {"year": 2026, "month": 12}, format="json")

        snap_dec_before = MonthlySavingsSnapshot.objects.get(owner=self.user, year=2026, month=12)
        self.assertEqual(snap_dec_before.cumulative_savings, Decimal("800000.00"))

        # Reopen Oct, add forgotten $100,000 expense, and re-close Oct (new surplus = 300k)
        self.client.post(reverse("savings-reopen-month"), {"year": 2026, "month": 10}, format="json")
        self._add_tx("expense", "100000.00", "2026-10-20", category=self.cat_exp.id)
        self.client.post(reverse("savings-close-month"), {"year": 2026, "month": 10}, format="json")

        # Cascade must update Oct=300k, Nov=550k, Dec=700k
        s_oct = MonthlySavingsSnapshot.objects.get(owner=self.user, year=2026, month=10)
        s_nov = MonthlySavingsSnapshot.objects.get(owner=self.user, year=2026, month=11)
        s_dec = MonthlySavingsSnapshot.objects.get(owner=self.user, year=2026, month=12)

        self.assertEqual(s_oct.net_saved_month, Decimal("300000.00"))
        self.assertEqual(s_oct.cumulative_savings, Decimal("300000.00"))
        self.assertEqual(s_nov.net_saved_month, Decimal("250000.00"))
        self.assertEqual(s_nov.cumulative_savings, Decimal("550000.00"))
        self.assertEqual(s_dec.net_saved_month, Decimal("150000.00"))
        self.assertEqual(s_dec.cumulative_savings, Decimal("700000.00"))

    def test_negative_surplus_suggests_zero_and_goal_reached_toast(self):
        # Expenses > Income -> suggested_surplus must be 0.00
        self._add_tx("income", "200000.00", "2026-12-03", category=self.cat_inc.id)
        self._add_tx("expense", "350000.00", "2026-12-04", category=self.cat_exp.id)
        ov = self.client.get(reverse("savings-overview"), {"year": 2026, "month": 12}).data
        self.assertEqual(Decimal(ov["selected_month"]["suggested_surplus"]), Decimal("0.00"))

        # Savings transfer reaching 100% of goal (500k) triggers savings_goal_reached info Toast
        tr = self.client.post(
            reverse("savings-transfer"),
            {
                "direction": "in",
                "amount": "500000.00",
                "date": "2026-12-06",
                "account": self.bank.id,
                "goal": self.goal.id,
            },
            format="json",
        )
        self.assertEqual(tr.status_code, status.HTTP_201_CREATED)
        codes = [a["code"] for a in tr.data["alerts"]]
        self.assertIn("savings_goal_reached", codes)

    def test_phase3_isolation_between_users(self):
        self._add_tx("savings_in", "300000.00", "2026-12-05")
        self.client.post(
            reverse("savings-close-month"),
            {"year": 2026, "month": 12, "deposit_amount": "0.00"},
            format="json",
        )

        client_b, _, _ = self._register_user("otro_f3@pulso.app", name="Otro F3")
        ov_b = client_b.get(reverse("savings-overview"), {"year": 2026, "month": 12}).data
        self.assertEqual(Decimal(ov_b["cumulative_savings"]), Decimal("0.00"))
        self.assertFalse(ov_b["selected_month"]["is_closed"])

        # User B cannot transfer referencing User A's account/goal
        bad_tr = client_b.post(
            reverse("savings-transfer"),
            {
                "direction": "in",
                "amount": "10000.00",
                "account": self.bank.id,
                "goal": self.goal.id,
            },
            format="json",
        )
        self.assertEqual(bad_tr.status_code, status.HTTP_400_BAD_REQUEST)


class Phase4ParseLeaksBackupTests(BaseAuthMixin, TestCase):
    def setUp(self):
        self.client, self.user, _ = self._register_user("fase4@pulso.app", name="Fase4")
        self.nequi = Account.objects.filter(owner=self.user, account_type=Account.AccountType.WALLET).first()
        self.cash = Account.objects.filter(owner=self.user, account_type=Account.AccountType.CASH).first()
        self.bank = Account.objects.filter(owner=self.user, account_type=Account.AccountType.BANK).first()
        self.cat_food = Category.objects.filter(owner=self.user, name__icontains="Aliment").first()
        self.cat_inc = Category.objects.filter(owner=self.user, kind=Category.Kind.INCOME).first()

    def test_natural_language_parse_preview_extracts_fields_without_saving(self):
        before_count = Transaction.objects.filter(owner=self.user).count()

        r1 = self.client.post(
            reverse("transaction-parse"),
            {"text": "almuerzo 22k nequi"},
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_200_OK)
        self.assertEqual(r1.data["kind"], "expense")
        self.assertEqual(Decimal(r1.data["amount"]), Decimal("22000.00"))
        self.assertEqual(r1.data["account"], self.nequi.id)
        self.assertEqual(r1.data["category"], self.cat_food.id)

        r2 = self.client.post(
            reverse("transaction-parse"),
            {"text": "pago finde 350.000 efectivo"},
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_200_OK)
        self.assertEqual(r2.data["kind"], "income")
        self.assertEqual(r2.data["income_cadence"], "weekend")
        self.assertEqual(Decimal(r2.data["amount"]), Decimal("350000.00"))
        self.assertEqual(r2.data["account"], self.cash.id)

        # Parse must NEVER persist transactions
        self.assertEqual(Transaction.objects.filter(owner=self.user).count(), before_count)

    def test_analytics_leaks_and_annual_20pct_savings_estimate(self):
        # 3 small ant expenses <= 30,000 totaling 55,000 + 1 large expense 400,000
        for amt, desc in [("12000.00", "Café"), ("18000.00", "Café"), ("25000.00", "Domicilio"), ("400000.00", "Mercado grande")]:
            self.client.post(
                reverse("transaction-list"),
                {
                    "kind": "expense",
                    "amount": amt,
                    "date": "2026-12-10",
                    "account": self.bank.id,
                    "category": self.cat_food.id,
                    "description": desc,
                },
                format="json",
            )

        resp = self.client.get(reverse("analytics-leaks"), {"year": 2026, "month": 12})
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["ant_count"], 3)
        self.assertEqual(Decimal(resp.data["ant_total"]), Decimal("55000.00"))
        # 55,000 * 0.20 * 12 = 132,000.00
        self.assertEqual(
            Decimal(resp.data["annual_savings_if_reduced_20pct"]),
            Decimal("132000.00"),
        )

    def test_csv_export_neutralizes_formula_injection(self):
        for payload in ["=SUM(A1:A2)", "+CMD|' /C calc'!A0", "-2+3", "@HYPERLINK(1)"]:
            Transaction.objects.create(
                owner=self.user,
                kind="expense",
                amount=Decimal("10000.00"),
                date=date(2026, 12, 12),
                account=self.cash,
                description=payload,
            )

        resp = self.client.get(reverse("export-csv"), {"year": 2026, "month": 12})
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        csv_text = resp.content.decode("utf-8-sig")
        self.assertIn("'=SUM(A1:A2)", csv_text)
        self.assertIn("'+CMD|' /C calc'!A0", csv_text)
        self.assertIn("'-2+3", csv_text)
        self.assertIn("'@HYPERLINK(1)", csv_text)

    def test_needs_review_inbox_filter_and_classification(self):
        r = self.client.post(
            reverse("transaction-list"),
            {
                "kind": "expense",
                "amount": "15000.00",
                "date": "2026-12-14",
                "account": self.cash.id,
                "description": "Gasto rápido sin clasificar",
                "needs_review": True,
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)
        tx_id = r.data["transaction"]["id"]

        inbox = self.client.get(reverse("transaction-list"), {"needs_review": "true"})
        self.assertEqual(len(inbox.data), 1)
        self.assertEqual(inbox.data[0]["id"], tx_id)

        # Classify and clear needs_review
        patch = self.client.patch(
            reverse("transaction-detail", args=[tx_id]),
            {"category": self.cat_food.id, "needs_review": False},
            format="json",
        )
        self.assertEqual(patch.status_code, status.HTTP_200_OK)
        inbox_after = self.client.get(reverse("transaction-list"), {"needs_review": "true"})
        self.assertEqual(len(inbox_after.data), 0)

    def test_json_backup_and_restore_reproduces_exact_state_and_preserves_other_users(self):
        # Create rich state for User A
        self.bank.initial_balance = Decimal("500000.00")
        self.bank.save()
        goal = SavingsGoal.objects.create(
            owner=self.user, name="Portátil", target_amount=Decimal("3000000.00")
        )
        CategoryBudget.objects.create(
            owner=self.user, category=self.cat_food, year=2026, month=12, amount=Decimal("300000.00")
        )
        RecurringRule.objects.create(
            owner=self.user, name="Fibra", kind="expense", amount=Decimal("85000.00"),
            frequency="monthly", start_date=date(2026, 12, 1), due_day=10, account=self.bank, category=self.cat_food
        )
        self.client.post(
            reverse("transaction-list"),
            {
                "kind": "income", "amount": "1000000.00", "date": "2026-12-05",
                "income_cadence": "weekend", "account": self.bank.id, "category": self.cat_inc.id,
            },
            format="json",
        )
        self.client.post(
            reverse("transaction-list"),
            {
                "kind": "expense", "amount": "200000.00", "date": "2026-12-06",
                "account": self.bank.id, "category": self.cat_food.id, "description": "Mercado",
            },
            format="json",
        )
        self.client.post(
            reverse("savings-close-month"),
            {"year": 2026, "month": 12, "deposit_amount": "400000.00", "account": self.bank.id, "goal": goal.id},
            format="json",
        )

        # Create independent User B data to verify strict isolation during restore
        client_b, user_b, _ = self._register_user("userb_backup@pulso.app", name="User B")
        acc_b = Account.objects.filter(owner=user_b, account_type=Account.AccountType.BANK).first()
        Transaction.objects.create(
            owner=user_b, kind="income", amount=Decimal("999000.00"), date=date(2026, 12, 5), account=acc_b
        )

        # Snapshot expected dashboard & savings before export
        dash_before = self.client.get(reverse("dashboard"), {"year": 2026, "month": 12}).data
        sav_before = self.client.get(reverse("savings-overview"), {"year": 2026, "month": 12}).data

        # Export JSON backup
        backup_resp = self.client.get(reverse("backup-json"))
        self.assertEqual(backup_resp.status_code, status.HTTP_200_OK)
        backup_payload = backup_resp.data

        # Corrupt/mutate User A data (delete goals, add extra account)
        SavingsGoal.objects.filter(owner=self.user).delete()
        Account.objects.create(owner=self.user, name="Basura temporal", account_type="cash")

        # Invalid backup payload must fail with 400 and NOT wipe data
        bad_resp = self.client.post(reverse("backup-json"), {"version": 999}, format="json")
        self.assertEqual(bad_resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Restore valid backup
        restore_resp = self.client.post(reverse("backup-json"), backup_payload, format="json")
        self.assertEqual(restore_resp.status_code, status.HTTP_200_OK)

        # Verify User A's state is reproduced identically!
        dash_after = self.client.get(reverse("dashboard"), {"year": 2026, "month": 12}).data
        sav_after = self.client.get(reverse("savings-overview"), {"year": 2026, "month": 12}).data

        self.assertEqual(dash_after["disponible_real"], dash_before["disponible_real"])
        self.assertEqual(dash_after["operational_total"], dash_before["operational_total"])
        self.assertEqual(dash_after["cumulative_savings"], dash_before["cumulative_savings"])
        self.assertEqual(dash_after["pending_fixed_expenses"], dash_before["pending_fixed_expenses"])
        self.assertEqual(sav_after["selected_month"]["is_closed"], True)
        self.assertEqual(len(sav_after["goals"]), 1)
        self.assertEqual(Decimal(sav_after["goals"][0]["current_amount"]), Decimal("400000.00"))
        self.assertFalse(Account.objects.filter(owner=self.user, name="Basura temporal").exists())

        # Verify User B was NOT affected at all
        self.assertEqual(Transaction.objects.filter(owner=user_b).count(), 1)
        self.assertEqual(
            Decimal(client_b.get(reverse("dashboard"), {"year": 2026, "month": 12}).data["operational_total"]),
            Decimal("999000.00"),
        )
