import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Pencil,
  PiggyBank,
  Plus,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react'
import { api, ApiError } from '../api/client'
import { QuickParseBar } from '../components/QuickParseBar'
import {
  COLOR_BAR_CLASS,
  COLOR_SOFT_BG_CLASS,
  LucideIcon,
} from '../components/ui/LucideIcon'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type {
  DashboardData,
  ParsedTransactionPreview,
  SavingsGoal,
  Transaction,
  TransactionKind,
} from '../types'
import { formatMoney, formatShortDate, MONTH_LABELS_ES } from '../utils/format'

interface DashboardPageProps {
  data: DashboardData | null
  recentTransactions: Transaction[]
  loading: boolean
  isOnline: boolean
  year: number
  month: number
  onChangeMonth: (year: number, month: number) => void
  onOpenNewTransaction: (kind?: TransactionKind, goalId?: number | null) => void
  onAdjustParsedPreview: (preview: ParsedTransactionPreview) => void
  onOpenNewGoal: () => void
  onEditGoal: (goal: SavingsGoal) => void
  onGoalsChanged: () => void
  onViewAllTransactions: () => void
  onViewBudgets: () => void
  onViewRecurring: () => void
  onViewSavings: () => void
}

export function DashboardPage({
  data,
  recentTransactions,
  loading,
  isOnline,
  year,
  month,
  onChangeMonth,
  onOpenNewTransaction,
  onAdjustParsedPreview,
  onOpenNewGoal,
  onEditGoal,
  onGoalsChanged,
  onViewAllTransactions,
  onViewBudgets,
  onViewRecurring,
  onViewSavings,
}: DashboardPageProps) {
  const { currency, privacyMode } = useAuth()
  const { pushToast } = useToast()

  function stepMonth(delta: number) {
    let nextMonth = month + delta
    let nextYear = year
    if (nextMonth < 1) {
      nextMonth = 12
      nextYear -= 1
    } else if (nextMonth > 12) {
      nextMonth = 1
      nextYear += 1
    }
    onChangeMonth(nextYear, nextMonth)
  }

  async function handleDeleteGoal(goal: SavingsGoal) {
    if (!window.confirm(`¿Eliminar la meta "${goal.name}"? Tus movimientos de ahorro se conservarán.`)) {
      return
    }
    try {
      await api.deleteGoal(goal.id)
      pushToast({
        level: 'info',
        title: 'Meta eliminada',
        message: `"${goal.name}" fue eliminada.`,
      })
      onGoalsChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo eliminar',
        message: err instanceof ApiError ? err.message : 'Intenta nuevamente.',
      })
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-2xl bg-card border border-subtle" />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="h-28 animate-pulse rounded-2xl bg-card border border-subtle" />
          <div className="h-28 animate-pulse rounded-2xl bg-card border border-subtle" />
          <div className="h-28 animate-pulse rounded-2xl bg-card border border-subtle" />
        </div>
      </div>
    )
  }

  if (!data) return null

  const disponibleNum = Number(data.disponible_real)
  const maxWeekVal = Math.max(
    1,
    ...data.weekly_breakdown.flatMap((w) => [Number(w.income), Number(w.expense)]),
  )

  return (
    <div className="space-y-6">
      {/* Header & Month Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold tracking-tight text-primary sm:text-2xl">
            Resumen financiero
          </h1>
          <p className="text-xs text-muted sm:text-sm">
            Pulso en tiempo real de tus saldos, ingresos y metas
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-subtle bg-card p-1">
          <button
            type="button"
            onClick={() => stepMonth(-1)}
            aria-label="Mes anterior"
            className="aurora-hover flex h-11 w-11 items-center justify-center rounded-lg text-muted hover:bg-elevated hover:text-primary"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <span className="min-w-[116px] text-center text-sm font-bold text-primary">
            {MONTH_LABELS_ES[month - 1]} {year}
          </span>
          <button
            type="button"
            onClick={() => stepMonth(1)}
            aria-label="Mes siguiente"
            className="aurora-hover flex h-11 w-11 items-center justify-center rounded-lg text-muted hover:bg-elevated hover:text-primary"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Quick Natural-Language Parse Bar (Phase 4) */}
      <QuickParseBar
        disabled={!isOnline}
        onSaved={onGoalsChanged}
        onAdjustPreview={onAdjustParsedPreview}
      />

      {/* Exclusive Balance Hero Card (Aurora gradient) */}
      <section className="balance-hero-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/85">
              <span>Disponible Real</span>
              {disponibleNum < 0 && (
                <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-bold">
                  Saldo negativo
                </span>
              )}
            </div>
            <p className="money mt-1.5 break-words text-3xl font-extrabold tracking-tight sm:text-4xl">
              {formatMoney(data.disponible_real, currency, { privacy: privacyMode })}
            </p>
            <p className="mt-2 text-xs text-white/85 sm:text-sm">
              Ritmo diario sugerido:{' '}
              <strong className="money font-bold text-white">
                {formatMoney(data.daily_suggested_pace, currency, { privacy: privacyMode })}/día
              </strong>{' '}
              ({data.remaining_days_in_month} días restantes)
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:min-w-[520px]">
            <div className="rounded-xl bg-white/15 px-3 py-2.5 backdrop-blur-xs">
              <p className="text-[11px] font-medium text-white/80">Operativas</p>
              <p className="money mt-0.5 truncate text-sm font-bold text-white">
                {formatMoney(data.operational_total, currency, { privacy: privacyMode })}
              </p>
            </div>
            <div className="rounded-xl bg-white/15 px-3 py-2.5 backdrop-blur-xs">
              <p className="text-[11px] font-medium text-white/80">Deuda tarjetas</p>
              <p className="money mt-0.5 truncate text-sm font-bold text-white">
                {formatMoney(data.card_debt_total, currency, { privacy: privacyMode })}
              </p>
            </div>
            <button
              type="button"
              onClick={onViewRecurring}
              className="rounded-xl bg-white/15 px-3 py-2.5 text-left backdrop-blur-xs transition-colors hover:bg-white/25"
            >
              <p className="text-[11px] font-medium text-white/80">
                Fijos pend. ({data.pending_fixed_count})
              </p>
              <p className="money mt-0.5 truncate text-sm font-bold text-white">
                {formatMoney(data.pending_fixed_expenses, currency, { privacy: privacyMode })}
              </p>
            </button>
            <button
              type="button"
              onClick={onViewSavings}
              className="rounded-xl bg-white/15 px-3 py-2.5 text-left backdrop-blur-xs transition-colors hover:bg-white/25"
            >
              <p className="text-[11px] font-medium text-white/80">Ahorro acum.</p>
              <p className="money mt-0.5 truncate text-sm font-bold text-white">
                {formatMoney(data.cumulative_savings, currency, { privacy: privacyMode })}
              </p>
            </button>
          </div>
        </div>
      </section>

      {/* Budgets Quick Preview Strip (Phase 2) */}
      {data.budgets_preview.length > 0 && (
        <section className="rounded-2xl border border-subtle bg-card p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-primary">Presupuestos del mes</h2>
              <p className="text-xs text-muted">
                {data.budgets_alert_count > 0
                  ? `${data.budgets_alert_count} categoría(s) en alerta o excedida`
                  : 'Todos tus presupuestos dentro del rango normal'}
              </p>
            </div>
            <button
              type="button"
              onClick={onViewBudgets}
              className="aurora-hover h-11 rounded-xl px-3 text-xs font-semibold text-brand hover:bg-brand/10"
            >
              Gestionar
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.budgets_preview.map((b) => {
              const pct = Number(b.progress_pct)
              const barClass =
                b.status === 'danger'
                  ? 'bg-danger'
                  : b.status === 'warning'
                    ? 'bg-warning'
                    : 'bg-brand'
              const textClass =
                b.status === 'danger'
                  ? 'text-danger'
                  : b.status === 'warning'
                    ? 'text-warning'
                    : 'text-brand'
              return (
                <div key={b.id} className="rounded-xl bg-elevated/60 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-bold text-primary">{b.category_name}</span>
                    <span className={`money shrink-0 font-bold ${textClass}`}>
                      {pct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-subtle/70">
                    <div
                      className={`h-full rounded-full ${barClass} transition-all duration-300`}
                      style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                    />
                  </div>
                  <p className="money text-[11px] text-muted truncate">
                    {formatMoney(b.spent, currency, { privacy: privacyMode })} /{' '}
                    {formatMoney(b.amount, currency, { privacy: privacyMode })}
                  </p>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Hoy / Esta semana / Este mes */}
      <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {[
          { key: 'today', title: 'Hoy', sub: formatShortDate(data.today_date), p: data.periods.today },
          { key: 'week', title: 'Esta semana', sub: 'Lunes a domingo', p: data.periods.week },
          {
            key: 'month',
            title: `${MONTH_LABELS_ES[month - 1]} ${year}`,
            sub:
              data.month_savings_rate_pct !== null
                ? `Ahorro del flujo: ${data.month_savings_rate_pct}%`
                : 'Sin ingresos registrados',
            p: data.periods.month,
          },
        ].map((item) => {
          const netNum = Number(item.p.net)
          return (
            <div
              key={item.key}
              className="rounded-2xl border border-subtle bg-card p-4 flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-primary truncate">{item.title}</h2>
                  <p className="text-xs text-muted truncate">{item.sub}</p>
                </div>
                <span
                  className={`money shrink-0 rounded-lg px-2 py-1 text-xs font-bold ${
                    netNum >= 0
                      ? 'bg-income/15 text-income'
                      : 'bg-danger/15 text-danger'
                  }`}
                >
                  {formatMoney(item.p.net, currency, { signed: true, privacy: privacyMode })}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-subtle">
                <div className="min-w-0">
                  <span className="flex items-center gap-1 text-[11px] text-muted">
                    <ArrowUpRight className="h-3.5 w-3.5 text-income shrink-0" />
                    Ingresos
                  </span>
                  <p className="money mt-0.5 truncate text-sm font-bold text-income">
                    {formatMoney(item.p.income, currency, { signed: true, privacy: privacyMode })}
                  </p>
                </div>
                <div className="min-w-0">
                  <span className="flex items-center gap-1 text-[11px] text-muted">
                    <ArrowDownRight className="h-3.5 w-3.5 text-danger shrink-0" />
                    Gastos
                  </span>
                  <p className="money mt-0.5 truncate text-sm font-bold text-danger">
                    {Number(item.p.expense) > 0
                      ? formatMoney(-Number(item.p.expense), currency, { privacy: privacyMode })
                      : formatMoney(0, currency, { privacy: privacyMode })}
                  </p>
                </div>
              </div>
            </div>
          )
        })}
      </section>

      {/* Main 2-column layout on lg+ : Weekly Breakdown + Goals */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Weekly S1-S5 Breakdown */}
        <section className="rounded-2xl border border-subtle bg-card p-5 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-primary">
                <CalendarDays className="h-4 w-4 text-brand" />
                Desglose semanal (S1–S5)
              </h2>
              <p className="text-xs text-muted">
                Ingresos semanales y de fin de semana frente a gastos
              </p>
            </div>
            {Number(data.weekend_average_income) > 0 && (
              <div className="rounded-xl bg-elevated px-3 py-1.5 text-right">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-muted">
                  Prom. fin de semana
                </span>
                <span className="money text-xs font-bold text-income">
                  +{formatMoney(data.weekend_average_income, currency, { privacy: privacyMode })}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-3.5">
            {data.weekly_breakdown.map((w) => {
              const inc = Number(w.income)
              const exp = Number(w.expense)
              const incPct = Math.min(100, Math.round((inc / maxWeekVal) * 100))
              const expPct = Math.min(100, Math.round((exp / maxWeekVal) * 100))
              return (
                <div key={w.week} className="rounded-xl bg-elevated/60 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-brand">{w.week}</span>
                      <span className="text-muted">Días {w.range}</span>
                      {Number(w.weekend_income) > 0 && (
                        <span className="rounded-md bg-income/15 px-1.5 py-0.5 text-[10px] font-semibold text-income">
                          Finde +{formatMoney(w.weekend_income, currency, { privacy: privacyMode })}
                        </span>
                      )}
                    </div>
                    <div className="money flex items-center gap-3 font-semibold">
                      <span className="text-income">
                        +{formatMoney(inc, currency, { privacy: privacyMode })}
                      </span>
                      <span className="text-danger">
                        {exp > 0
                          ? formatMoney(-exp, currency, { privacy: privacyMode })
                          : formatMoney(0, currency, { privacy: privacyMode })}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-subtle/60">
                      <div
                        className="h-full rounded-full bg-income transition-all duration-300"
                        style={{ width: `${incPct}%` }}
                      />
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-subtle/60">
                      <div
                        className="h-full rounded-full bg-danger transition-all duration-300"
                        style={{ width: `${expPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {/* Metas de Ahorro con Barra de Avance (detalle Fase 3 en Fase 1) */}
        <section className="rounded-2xl border border-subtle bg-card p-5 lg:col-span-5 flex flex-col">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-primary">
                <Target className="h-4 w-4 text-vault" />
                Metas de ahorro
              </h2>
              <p className="text-xs text-muted">Avance calculado desde tus aportes</p>
            </div>
            <button
              type="button"
              onClick={onOpenNewGoal}
              className="btn-primary flex h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
            >
              <Plus className="h-4 w-4" />
              <span>Nueva meta</span>
            </button>
          </div>

          {data.goals.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-subtle bg-elevated/40 p-6 text-center">
              <PiggyBank className="mb-2 h-8 w-8 text-vault" />
              <p className="text-sm font-semibold text-primary">Aún no tienes metas creadas</p>
              <p className="mt-1 text-xs text-muted">
                Crea una meta para ver tu barra de avance con cada aporte de ahorro.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {data.goals.map((goal) => {
                const pct = Math.max(0, Number(goal.progress_pct))
                const barWidth = Math.min(100, pct)
                const softBg = COLOR_SOFT_BG_CLASS[goal.color] || COLOR_SOFT_BG_CLASS.vault
                const barClass = COLOR_BAR_CLASS[goal.color] || COLOR_BAR_CLASS.vault

                return (
                  <div
                    key={goal.id}
                    className="rounded-xl border border-subtle bg-elevated/50 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${softBg}`}
                        >
                          <LucideIcon name={goal.icon} className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold text-primary">{goal.name}</h3>
                          <p className="money text-xs text-muted">
                            {formatMoney(goal.current_amount, currency, { privacy: privacyMode })} de{' '}
                            {formatMoney(goal.target_amount, currency, { privacy: privacyMode })}
                          </p>
                        </div>
                      </div>
                      <span className="money shrink-0 rounded-lg bg-vault/15 px-2 py-1 text-xs font-bold text-vault">
                        {pct.toFixed(1)}%
                      </span>
                    </div>

                    {/* Progress bar */}
                    <div
                      className="h-2.5 w-full overflow-hidden rounded-full bg-subtle/70"
                      role="progressbar"
                      aria-valuenow={Math.round(barWidth)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`Avance de ${goal.name}`}
                    >
                      <div
                        className={`h-full rounded-full ${barClass} transition-all duration-300`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="money text-[11px] text-muted">
                        Falta:{' '}
                        <strong className="text-primary">
                          {formatMoney(goal.remaining_amount, currency, { privacy: privacyMode })}
                        </strong>
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenNewTransaction('savings_in', goal.id)}
                          className="aurora-hover h-9 rounded-lg bg-vault/15 px-2.5 text-xs font-semibold text-vault hover:bg-vault/25"
                        >
                          + Aportar
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditGoal(goal)}
                          aria-label={`Editar meta ${goal.name}`}
                          className="aurora-hover flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-card hover:text-primary"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteGoal(goal)}
                          aria-label={`Eliminar meta ${goal.name}`}
                          className="aurora-hover flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-card hover:text-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Tabla Resumen Mensual con columna % ahorrado (detalle Fase 3 en Fase 1) */}
      <section className="rounded-2xl border border-subtle bg-card p-5">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-primary">
              <TrendingUp className="h-4 w-4 text-brand" />
              Evolución mensual y % ahorrado
            </h2>
            <p className="text-xs text-muted">
              Últimos 6 meses hasta {MONTH_LABELS_ES[month - 1]} {year}
            </p>
          </div>
        </div>

        {/* Mobile Cards (< 768px) — zero horizontal scroll */}
        <div className="space-y-2.5 md:hidden">
          {data.monthly_summary.map((row) => {
            const rateNum = row.savings_rate_pct !== null ? Number(row.savings_rate_pct) : null
            return (
              <div
                key={`${row.year}-${row.month}`}
                className="rounded-xl border border-subtle bg-elevated/50 p-3.5"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-primary">{row.label}</span>
                  <span
                    className={`money rounded-lg px-2 py-0.5 text-xs font-bold ${
                      rateNum === null
                        ? 'bg-elevated text-muted'
                        : rateNum >= 0
                          ? 'bg-income/15 text-income'
                          : 'bg-danger/15 text-danger'
                    }`}
                  >
                    % ahorrado: {rateNum === null ? '—' : `${row.savings_rate_pct}%`}
                  </span>
                </div>
                <div className="money grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="block text-[11px] text-muted">Ingresos</span>
                    <span className="font-semibold text-income">
                      +{formatMoney(row.income, currency, { privacy: privacyMode })}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-muted">Gastos</span>
                    <span className="font-semibold text-danger">
                      {Number(row.expense) > 0
                        ? formatMoney(-Number(row.expense), currency, { privacy: privacyMode })
                        : formatMoney(0, currency, { privacy: privacyMode })}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-muted">Flujo neto</span>
                    <span
                      className={`font-semibold ${
                        Number(row.net_flow) >= 0 ? 'text-income' : 'text-danger'
                      }`}
                    >
                      {formatMoney(row.net_flow, currency, { signed: true, privacy: privacyMode })}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-muted">Apartado ahorro</span>
                    <span className="font-semibold text-vault">
                      {formatMoney(row.savings_apartado, currency, { privacy: privacyMode })}
                    </span>
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Tablet/Desktop Table (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-subtle text-xs text-muted">
                <th className="py-2.5 pr-4 font-semibold">Mes</th>
                <th className="py-2.5 px-3 text-right font-semibold">Ingresos</th>
                <th className="py-2.5 px-3 text-right font-semibold">Gastos</th>
                <th className="py-2.5 px-3 text-right font-semibold">Flujo neto</th>
                <th className="py-2.5 px-3 text-right font-semibold">Apartado ahorro</th>
                <th className="py-2.5 pl-3 text-right font-semibold">% ahorrado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {data.monthly_summary.map((row) => {
                const rateNum = row.savings_rate_pct !== null ? Number(row.savings_rate_pct) : null
                const netNum = Number(row.net_flow)
                return (
                  <tr
                    key={`${row.year}-${row.month}`}
                    className="aurora-hover hover:bg-elevated/50"
                  >
                    <td className="py-3 pr-4 font-semibold text-primary">{row.label}</td>
                    <td className="money py-3 px-3 text-right font-medium text-income">
                      +{formatMoney(row.income, currency, { privacy: privacyMode })}
                    </td>
                    <td className="money py-3 px-3 text-right font-medium text-danger">
                      {Number(row.expense) > 0
                        ? formatMoney(-Number(row.expense), currency, { privacy: privacyMode })
                        : formatMoney(0, currency, { privacy: privacyMode })}
                    </td>
                    <td
                      className={`money py-3 px-3 text-right font-semibold ${
                        netNum >= 0 ? 'text-income' : 'text-danger'
                      }`}
                    >
                      {formatMoney(row.net_flow, currency, { signed: true, privacy: privacyMode })}
                    </td>
                    <td className="money py-3 px-3 text-right font-medium text-vault">
                      {formatMoney(row.savings_apartado, currency, { privacy: privacyMode })}
                    </td>
                    <td className="money py-3 pl-3 text-right">
                      <span
                        className={`inline-block rounded-lg px-2 py-0.5 text-xs font-bold ${
                          rateNum === null
                            ? 'bg-elevated text-muted'
                            : rateNum >= 0
                              ? 'bg-income/15 text-income'
                              : 'bg-danger/15 text-danger'
                        }`}
                      >
                        {rateNum === null ? '—' : `${row.savings_rate_pct}%`}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Transactions Preview */}
      <section className="rounded-2xl border border-subtle bg-card p-5">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-primary">Últimos movimientos</h2>
          <button
            type="button"
            onClick={onViewAllTransactions}
            className="aurora-hover h-11 rounded-xl px-3 text-xs font-semibold text-brand hover:bg-brand/10"
          >
            Ver todos
          </button>
        </div>

        {recentTransactions.length === 0 ? (
          <p className="rounded-xl bg-elevated/50 p-6 text-center text-sm text-muted">
            Todavía no hay movimientos en este mes. Pulsa <strong>Registrar</strong> para empezar.
          </p>
        ) : (
          <div className="divide-y divide-subtle">
            {recentTransactions.slice(0, 6).map((tx) => {
              const isIncome = tx.kind === 'income'
              const isExpense = tx.kind === 'expense'
              const isSavings = tx.kind === 'savings_in' || tx.kind === 'savings_out'
              return (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        isIncome
                          ? 'bg-income/15 text-income'
                          : isExpense
                            ? 'bg-danger/15 text-danger'
                            : isSavings
                              ? 'bg-vault/15 text-vault'
                              : 'bg-brand/15 text-brand'
                      }`}
                    >
                      <LucideIcon
                        name={
                          tx.category_icon ||
                          (isSavings ? 'piggy-bank' : tx.kind === 'transfer' ? 'wallet' : 'tag')
                        }
                        className="h-5 w-5"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-primary">
                        {tx.description || tx.category_name || tx.goal_name || 'Movimiento'}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {formatShortDate(tx.date)} · {tx.account_name}
                        {tx.to_account_name ? ` → ${tx.to_account_name}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="money shrink-0 text-right text-sm font-bold">
                    {isIncome && (
                      <span className="inline-flex items-center gap-0.5 text-income">
                        <ArrowUpRight className="h-4 w-4" />
                        {formatMoney(tx.amount, currency, { signed: true, privacy: privacyMode })}
                      </span>
                    )}
                    {isExpense && (
                      <span className="inline-flex items-center gap-0.5 text-danger">
                        <ArrowDownRight className="h-4 w-4" />
                        {formatMoney(-Number(tx.amount), currency, { privacy: privacyMode })}
                      </span>
                    )}
                    {tx.kind === 'transfer' && (
                      <span className="text-brand">
                        {formatMoney(tx.amount, currency, { privacy: privacyMode })}
                      </span>
                    )}
                    {isSavings && (
                      <span className="text-vault">
                        {tx.kind === 'savings_in' ? '+' : '−'}
                        {formatMoney(tx.amount, currency, { privacy: privacyMode })}
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
