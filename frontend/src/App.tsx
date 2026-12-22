import { Activity } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api/client'
import { GoalModal } from './components/GoalModal'
import { TransactionModal } from './components/TransactionModal'
import { ToastContainer } from './components/ui/ToastContainer'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ToastProvider, useToast } from './context/ToastContext'
import { AppLayout, type NavTab } from './layouts/AppLayout'
import { AccountsPage } from './pages/AccountsPage'
import { AnalyticsPage } from './pages/AnalyticsPage'
import { AuthPage } from './pages/AuthPage'
import { BudgetsPage } from './pages/BudgetsPage'
import { CategoriesPage } from './pages/CategoriesPage'
import { DashboardPage } from './pages/DashboardPage'
import { RecurringPage } from './pages/RecurringPage'
import { SavingsVaultPage } from './pages/SavingsVaultPage'
import { TransactionsPage } from './pages/TransactionsPage'
import type {
  Account,
  AnalyticsLeaksData,
  Category,
  CategoryBudgetItem,
  DashboardData,
  ParsedTransactionPreview,
  RecurringMonthResponse,
  SavingsGoal,
  SavingsOverviewData,
  Transaction,
  TransactionKind,
} from './types'
import { useOnlineStatus } from './utils/pwa'

function AuthenticatedApp() {
  const { pushToast } = useToast()
  const isOnline = useOnlineStatus()
  const now = new Date()

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard')
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)

  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [savingsOverview, setSavingsOverview] = useState<SavingsOverviewData | null>(null)
  const [analyticsLeaks, setAnalyticsLeaks] = useState<AnalyticsLeaksData | null>(null)
  const [reviewItems, setReviewItems] = useState<Transaction[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [budgets, setBudgets] = useState<CategoryBudgetItem[]>([])
  const [recurringData, setRecurringData] = useState<RecurringMonthResponse | null>(null)
  const [goals, setGoals] = useState<SavingsGoal[]>([])
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [loadingData, setLoadingData] = useState(true)

  // Filters for TransactionsPage
  const [search, setSearch] = useState('')
  const [kindFilter, setKindFilter] = useState('')
  const [accountFilter, setAccountFilter] = useState('')
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  // Modals
  const [txModalOpen, setTxModalOpen] = useState(false)
  const [editingTx, setEditingTx] = useState<Transaction | null>(null)
  const [prefillTx, setPrefillTx] = useState<ParsedTransactionPreview | null>(null)
  const [txDefaultKind, setTxDefaultKind] = useState<TransactionKind>('expense')
  const [txDefaultGoalId, setTxDefaultGoalId] = useState<number | null>(null)

  const [goalModalOpen, setGoalModalOpen] = useState(false)
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null)

  const refreshCore = useCallback(async () => {
    setLoadingData(true)
    try {
      const [
        dashRes,
        savRes,
        leaksRes,
        reviewRes,
        accRes,
        catRes,
        budgetsRes,
        recRes,
        goalsRes,
      ] = await Promise.all([
        api.getDashboard(year, month),
        api.getSavingsOverview(year, month),
        api.getAnalyticsLeaks(year, month),
        api.listTransactions({ needs_review: true }),
        api.listAccounts(),
        api.listCategories(),
        api.listBudgets(year, month),
        api.listRecurring(year, month),
        api.listGoals(),
      ])
      setDashboard(dashRes)
      setSavingsOverview(savRes)
      setAnalyticsLeaks(leaksRes)
      setReviewItems(reviewRes)
      setAccounts(accRes)
      setCategories(catRes)
      setBudgets(budgetsRes.budgets)
      setRecurringData(recRes)
      setGoals(goalsRes)
    } catch {
      if (navigator.onLine) {
        pushToast({
          level: 'danger',
          title: 'Error de carga',
          message: 'No pudimos sincronizar tus datos financieros.',
        })
      }
    } finally {
      setLoadingData(false)
    }
  }, [year, month, pushToast])

  const refreshTransactions = useCallback(async () => {
    try {
      const list = await api.listTransactions({
        year,
        month,
        kind: kindFilter || undefined,
        account: accountFilter ? Number(accountFilter) : undefined,
        q: search.trim() || undefined,
      })
      setTransactions(list)
    } catch {
      // handled gracefully in offline read-only mode
    }
  }, [year, month, kindFilter, accountFilter, search])

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshCore(), refreshTransactions()])
  }, [refreshCore, refreshTransactions])

  useEffect(() => {
    refreshCore()
  }, [refreshCore])

  useEffect(() => {
    refreshTransactions()
  }, [refreshTransactions])

  function openNewTransaction(kind: TransactionKind = 'expense', goalId: number | null = null) {
    if (!isOnline) {
      pushToast({
        level: 'warning',
        title: 'Sin conexión',
        message: 'La app está en modo solo consulta hasta que recuperes internet.',
      })
      return
    }
    setEditingTx(null)
    setPrefillTx(null)
    setTxDefaultKind(kind)
    setTxDefaultGoalId(goalId)
    setTxModalOpen(true)
  }

  function openAdjustParsed(preview: ParsedTransactionPreview) {
    setEditingTx(null)
    setPrefillTx(preview)
    setTxDefaultKind(preview.kind)
    setTxDefaultGoalId(null)
    setTxModalOpen(true)
  }

  function openEditTransaction(tx: Transaction) {
    if (!isOnline) {
      pushToast({
        level: 'warning',
        title: 'Sin conexión',
        message: 'No es posible editar movimientos en modo sin conexión.',
      })
      return
    }
    setEditingTx(tx)
    setPrefillTx(null)
    setTxDefaultKind(tx.kind)
    setTxDefaultGoalId(tx.goal)
    setTxModalOpen(true)
  }

  return (
    <AppLayout
      activeTab={activeTab}
      isOnline={isOnline}
      pendingReviewCount={reviewItems.length}
      onSelectTab={setActiveTab}
      onOpenNewTransaction={() => openNewTransaction('expense', null)}
      onFocusSearch={() => {
        window.setTimeout(() => searchInputRef.current?.focus(), 60)
      }}
    >
      {activeTab === 'dashboard' && (
        <DashboardPage
          data={dashboard}
          recentTransactions={transactions}
          loading={loadingData}
          isOnline={isOnline}
          year={year}
          month={month}
          onChangeMonth={(y, m) => {
            setYear(y)
            setMonth(m)
          }}
          onOpenNewTransaction={openNewTransaction}
          onAdjustParsedPreview={openAdjustParsed}
          onOpenNewGoal={() => {
            setEditingGoal(null)
            setGoalModalOpen(true)
          }}
          onEditGoal={(goal) => {
            setEditingGoal(goal)
            setGoalModalOpen(true)
          }}
          onGoalsChanged={refreshAll}
          onViewAllTransactions={() => setActiveTab('transactions')}
          onViewBudgets={() => setActiveTab('budgets')}
          onViewRecurring={() => setActiveTab('recurring')}
          onViewSavings={() => setActiveTab('savings')}
        />
      )}

      {activeTab === 'transactions' && (
        <TransactionsPage
          transactions={transactions}
          accounts={accounts}
          year={year}
          month={month}
          search={search}
          kindFilter={kindFilter}
          accountFilter={accountFilter}
          searchRef={searchInputRef}
          onChangeMonth={(y, m) => {
            setYear(y)
            setMonth(m)
          }}
          onSearchChange={setSearch}
          onKindFilterChange={setKindFilter}
          onAccountFilterChange={setAccountFilter}
          onNewTransaction={() => openNewTransaction('expense', null)}
          onEditTransaction={openEditTransaction}
          onDeleted={refreshAll}
        />
      )}

      {activeTab === 'savings' && (
        <SavingsVaultPage
          data={savingsOverview}
          accounts={accounts}
          year={year}
          month={month}
          onChangeMonth={(y, m) => {
            setYear(y)
            setMonth(m)
          }}
          onChanged={refreshAll}
          onOpenNewGoal={() => {
            setEditingGoal(null)
            setGoalModalOpen(true)
          }}
          onEditGoal={(goal) => {
            setEditingGoal(goal)
            setGoalModalOpen(true)
          }}
        />
      )}

      {activeTab === 'budgets' && (
        <BudgetsPage
          budgets={budgets}
          categories={categories}
          year={year}
          month={month}
          onChangeMonth={(y, m) => {
            setYear(y)
            setMonth(m)
          }}
          onChanged={refreshAll}
          onOpenCategories={() => setActiveTab('categories')}
        />
      )}

      {activeTab === 'recurring' && (
        <RecurringPage
          data={recurringData}
          accounts={accounts}
          categories={categories}
          year={year}
          month={month}
          onChangeMonth={(y, m) => {
            setYear(y)
            setMonth(m)
          }}
          onChanged={refreshAll}
        />
      )}

      {activeTab === 'analytics' && (
        <AnalyticsPage
          data={analyticsLeaks}
          reviewItems={reviewItems}
          categories={categories}
          year={year}
          month={month}
          isOnline={isOnline}
          onChangeMonth={(y, m) => {
            setYear(y)
            setMonth(m)
          }}
          onChanged={refreshAll}
        />
      )}

      {activeTab === 'accounts' && (
        <AccountsPage accounts={accounts} onChanged={refreshAll} />
      )}

      {activeTab === 'categories' && (
        <CategoriesPage categories={categories} onChanged={refreshAll} />
      )}

      <TransactionModal
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        accounts={accounts}
        categories={categories}
        goals={goals}
        editing={editingTx}
        prefill={prefillTx}
        defaultKind={txDefaultKind}
        defaultGoalId={txDefaultGoalId}
        onSaved={refreshAll}
      />

      <GoalModal
        open={goalModalOpen}
        onClose={() => setGoalModalOpen(false)}
        editing={editingGoal}
        onSaved={refreshAll}
      />
    </AppLayout>
  )
}

function RootRouter() {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-app text-primary">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand/15 text-brand">
          <Activity className="h-6 w-6 animate-pulse" />
        </div>
        <p className="text-sm font-medium text-muted">Cargando Pulso...</p>
      </div>
    )
  }

  return user ? <AuthenticatedApp /> : <AuthPage />
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <RootRouter />
        <ToastContainer />
      </AuthProvider>
    </ToastProvider>
  )
}
