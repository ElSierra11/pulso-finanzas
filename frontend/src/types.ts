export type ThemeMode = 'dark' | 'light'

export type SemanticColor =
  | 'brand'
  | 'income'
  | 'vault'
  | 'danger'
  | 'warning'
  | 'info'
  | 'muted'

export interface UserPreferences {
  theme: ThemeMode
  currency: string
  privacy_mode: boolean
  min_available_threshold: string
  default_auto_save_pct: number
  ant_expense_threshold: string
}

export interface User {
  id: number
  email: string
  name: string
  preferences: UserPreferences
}

export type AccountType = 'cash' | 'bank' | 'wallet' | 'card'

export interface Account {
  id: number
  name: string
  account_type: AccountType
  initial_balance: string
  current_balance: string
  credit_limit: string | null
  cutoff_day: number | null
  payment_day: number | null
  icon: string
  color: SemanticColor
  created_at: string
}

export type CategoryKind = 'expense' | 'income'

export interface Category {
  id: number
  name: string
  kind: CategoryKind
  alert_threshold_pct: number
  icon: string
  color: SemanticColor
  created_at: string
}

export type BudgetStatus = 'normal' | 'warning' | 'danger'

export interface CategoryBudgetItem {
  id: number
  category: number
  category_name: string
  category_icon: string
  category_color: SemanticColor
  year: number
  month: number
  amount: string
  spent: string
  remaining: string
  overspent: string
  progress_pct: string
  threshold_pct: number
  status: BudgetStatus
}

export type RecurringKind = 'expense' | 'income'
export type RecurringFrequency = 'monthly' | 'weekly' | 'biweekly'

export interface RecurringOccurrence {
  period: string
  due_date: string
  is_paid: boolean
  transaction_id: number | null
}

export interface RecurringRuleItem {
  id: number
  name: string
  kind: RecurringKind
  amount: string
  frequency: RecurringFrequency
  start_date: string
  due_day: number
  account: number
  account_name: string
  category: number | null
  category_name: string | null
  category_icon: string | null
  active: boolean
  occurrences: RecurringOccurrence[]
}

export interface RecurringMonthResponse {
  year: number
  month: number
  pending_fixed_expenses: string
  paid_fixed_expenses: string
  pending_fixed_count: number
  rules: RecurringRuleItem[]
}

export interface SavingsGoal {
  id: number
  name: string
  icon: string
  color: SemanticColor
  target_amount: string
  current_amount: string
  remaining_amount: string
  progress_pct: string
  target_date: string | null
  created_at?: string
}

export type TransactionKind =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'savings_in'
  | 'savings_out'

export type IncomeCadence = '' | 'monthly' | 'weekly' | 'weekend' | 'occasional'

export interface Transaction {
  id: number
  operation_id: string
  kind: TransactionKind
  amount: string
  date: string
  income_cadence: IncomeCadence
  account: number
  account_name: string
  account_type: AccountType
  to_account: number | null
  to_account_name: string | null
  category: number | null
  category_name: string | null
  category_icon: string | null
  category_color: SemanticColor | null
  goal: number | null
  goal_name: string | null
  recurring_rule: number | null
  period: string
  description: string
  needs_review: boolean
  created_at: string
}

export interface ParsedTransactionPreview {
  raw_text: string
  kind: TransactionKind
  amount: string | null
  date: string
  income_cadence: IncomeCadence
  account: number | null
  account_name: string | null
  category: number | null
  category_name: string | null
  description: string
  needs_review: boolean
}

export interface CategoryBreakdownItem {
  category_id: number | null
  name: string
  icon: string
  color: SemanticColor
  total: string
  pct: string
  count: number
}

export interface LeakGroupItem {
  label: string
  category_name: string
  category_icon: string
  count: number
  total: string
  annual_savings_20pct: string
}

export interface AnalyticsLeaksData {
  year: number
  month: number
  total_expenses: string
  threshold: string
  ant_total: string
  ant_count: number
  ant_share_pct: string
  annual_savings_if_reduced_20pct: string
  pending_review_count: number
  category_breakdown: CategoryBreakdownItem[]
  top_leaks: LeakGroupItem[]
}

export type ToastLevel = 'success' | 'danger' | 'warning' | 'info'

export interface BackendAlert {
  level: ToastLevel
  code: string
  title: string
  message: string
  operation_id?: string | null
}

export interface PeriodTotals {
  income: string
  expense: string
  net: string
}

export interface WeeklyBreakdownItem {
  week: string
  range: string
  income: string
  expense: string
  net: string
  weekend_income: string
}

export interface MonthlySummaryItem {
  year: number
  month: number
  label: string
  income: string
  expense: string
  net_flow: string
  savings_apartado: string
  savings_rate_pct: string | null
}

export interface SavingsEvolutionItem {
  year: number
  month: number
  label: string
  income: string
  expense: string
  net_saved_month: string
  cumulative_savings: string
  savings_rate_pct: string | null
  is_closed: boolean
}

export interface SavingsSelectedMonth {
  year: number
  month: number
  label: string
  is_closed: boolean
  closed_at: string | null
  has_closing_deposit: boolean
  total_income: string
  total_expense: string
  savings_in: string
  savings_out: string
  net_saved_month: string
  raw_surplus: string
  suggested_surplus: string
  savings_rate_pct: string | null
}

export interface SavingsOverviewData {
  cumulative_savings: string
  total_assigned_to_goals: string
  unassigned_savings: string
  selected_month: SavingsSelectedMonth
  monthly_evolution: SavingsEvolutionItem[]
  goals: SavingsGoal[]
}

export interface DashboardData {
  year: number
  month: number
  today_date: string
  disponible_real: string
  operational_total: string
  card_debt_total: string
  pending_fixed_expenses: string
  pending_fixed_count: number
  cumulative_savings: string
  daily_suggested_pace: string
  remaining_days_in_month: number
  month_savings_rate_pct: string | null
  weekend_average_income: string
  budgets_alert_count: number
  budgets_preview: CategoryBudgetItem[]
  periods: {
    today: PeriodTotals
    week: PeriodTotals
    month: PeriodTotals
  }
  weekly_breakdown: WeeklyBreakdownItem[]
  monthly_summary: MonthlySummaryItem[]
  goals: SavingsGoal[]
}
