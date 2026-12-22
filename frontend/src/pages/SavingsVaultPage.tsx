import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Lock,
  LockOpen,
  Pencil,
  PiggyBank,
  Plus,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import {
  COLOR_BAR_CLASS,
  COLOR_SOFT_BG_CLASS,
  LucideIcon,
} from '../components/ui/LucideIcon'
import { Modal } from '../components/ui/Modal'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type { Account, SavingsGoal, SavingsOverviewData } from '../types'
import { formatMoney, MONTH_LABELS_ES, todayLocalIso } from '../utils/format'

interface SavingsVaultPageProps {
  data: SavingsOverviewData | null
  accounts: Account[]
  year: number
  month: number
  onChangeMonth: (year: number, month: number) => void
  onChanged: () => void
  onOpenNewGoal: () => void
  onEditGoal: (goal: SavingsGoal) => void
}

export function SavingsVaultPage({
  data,
  accounts,
  year,
  month,
  onChangeMonth,
  onChanged,
  onOpenNewGoal,
  onEditGoal,
}: SavingsVaultPageProps) {
  const { currency, privacyMode } = useAuth()
  const { pushAlerts, pushToast } = useToast()

  const operationalAccounts = accounts.filter((a) => a.account_type !== 'card')

  // Close-month form state
  const [closeDeposit, setCloseDeposit] = useState('0.00')
  const [closeAccountId, setCloseAccountId] = useState('')
  const [closeGoalId, setCloseGoalId] = useState('')
  const [closingBusy, setClosingBusy] = useState(false)

  // Transfer modal state
  const [transferOpen, setTransferOpen] = useState(false)
  const [transferDir, setTransferDir] = useState<'in' | 'out'>('in')
  const [transferAmount, setTransferAmount] = useState('')
  const [transferDate, setTransferDate] = useState(todayLocalIso())
  const [transferAccountId, setTransferAccountId] = useState('')
  const [transferGoalId, setTransferGoalId] = useState('')
  const [transferDesc, setTransferDesc] = useState('')
  const [transferBusy, setTransferBusy] = useState(false)

  useEffect(() => {
    if (data) {
      setCloseDeposit(data.selected_month.suggested_surplus)
    }
  }, [data?.selected_month.year, data?.selected_month.month, data?.selected_month.suggested_surplus])

  useEffect(() => {
    if (!closeAccountId && operationalAccounts[0]) {
      setCloseAccountId(String(operationalAccounts[0].id))
    }
  }, [operationalAccounts, closeAccountId])

  function stepMonth(delta: number) {
    let m = month + delta
    let y = year
    if (m < 1) {
      m = 12
      y -= 1
    } else if (m > 12) {
      m = 1
      y += 1
    }
    onChangeMonth(y, m)
  }

  function openTransfer(direction: 'in' | 'out', presetGoalId?: number | null) {
    setTransferDir(direction)
    setTransferAmount('')
    setTransferDate(todayLocalIso())
    setTransferAccountId(operationalAccounts[0] ? String(operationalAccounts[0].id) : '')
    setTransferGoalId(presetGoalId ? String(presetGoalId) : '')
    setTransferDesc('')
    setTransferOpen(true)
  }

  async function handleTransferSubmit(e: FormEvent) {
    e.preventDefault()
    const clean = transferAmount.replace(/\s+/g, '').replace(',', '.')
    if (!clean || Number(clean) <= 0) {
      pushToast({ level: 'danger', title: 'Monto inválido', message: 'Ingresa un monto mayor a cero.' })
      return
    }
    if (!transferAccountId) {
      pushToast({ level: 'danger', title: 'Falta cuenta', message: 'Selecciona una cuenta operativa.' })
      return
    }
    setTransferBusy(true)
    try {
      const res = await api.savingsTransfer({
        direction: transferDir,
        amount: clean,
        date: transferDate,
        account: Number(transferAccountId),
        goal: transferGoalId ? Number(transferGoalId) : null,
        description: transferDesc.trim() || undefined,
      })
      pushAlerts(res.alerts, onChanged)
      setTransferOpen(false)
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo registrar',
        message: err instanceof ApiError ? err.message : 'Verifica los datos.',
      })
    } finally {
      setTransferBusy(false)
    }
  }

  async function handleCloseMonth(e: FormEvent) {
    e.preventDefault()
    const clean = (closeDeposit || '0').replace(/\s+/g, '').replace(',', '.')
    setClosingBusy(true)
    try {
      const res = await api.closeSavingsMonth({
        year,
        month,
        deposit_amount: clean,
        account: closeAccountId ? Number(closeAccountId) : undefined,
        goal: closeGoalId ? Number(closeGoalId) : null,
      })
      pushAlerts(res.alerts)
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo cerrar el mes',
        message: err instanceof ApiError ? err.message : 'Intenta nuevamente.',
      })
    } finally {
      setClosingBusy(false)
    }
  }

  async function handleReopenMonth() {
    if (
      !window.confirm(
        `¿Reabrir ${MONTH_LABELS_ES[month - 1]} ${year}? Podrás editar movimientos y al volver a cerrar se recalcularán en cascada sin duplicar ahorro.`,
      )
    ) {
      return
    }
    setClosingBusy(true)
    try {
      const res = await api.reopenSavingsMonth({
        year,
        month,
        revert_closing_deposit: true,
      })
      pushAlerts(res.alerts)
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo reabrir',
        message: err instanceof ApiError ? err.message : 'Intenta nuevamente.',
      })
    } finally {
      setClosingBusy(false)
    }
  }

  async function handleDeleteGoal(goal: SavingsGoal) {
    if (!window.confirm(`¿Eliminar la meta "${goal.name}"? Tus movimientos de ahorro se conservarán.`)) {
      return
    }
    try {
      await api.deleteGoal(goal.id)
      pushToast({ level: 'info', title: 'Meta eliminada', message: `"${goal.name}" eliminada.` })
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo eliminar',
        message: err instanceof ApiError ? err.message : 'Intenta nuevamente.',
      })
    }
  }

  if (!data) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-2xl border border-subtle bg-card" />
        <div className="h-64 animate-pulse rounded-2xl border border-subtle bg-card" />
      </div>
    )
  }

  const sel = data.selected_month
  const evolution = data.monthly_evolution
  const maxCum = Math.max(
    1,
    ...evolution.map((e) => Math.max(Number(e.cumulative_savings), Math.abs(Number(e.net_saved_month)))),
  )

  // SVG chart coordinates (responsive viewBox 0 0 640 200)
  const chartW = 640
  const chartH = 190
  const padX = 36
  const padTop = 18
  const padBottom = 34
  const plotW = chartW - padX * 2
  const plotH = chartH - padTop - padBottom
  const stepX = evolution.length > 1 ? plotW / (evolution.length - 1) : plotW

  const linePoints = evolution
    .map((item, idx) => {
      const x = evolution.length === 1 ? padX + plotW / 2 : padX + idx * stepX
      const val = Math.max(0, Number(item.cumulative_savings))
      const y = padTop + plotH - (val / maxCum) * plotH
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  return (
    <div className="space-y-6">
      {/* Header + Month Switcher + Transfer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-primary sm:text-2xl">
            Caja de Ahorros
          </h1>
          <p className="text-xs text-muted sm:text-sm">
            Ahorro acumulativo mes tras mes, cierre asistido y metas
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-subtle bg-card p-1">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              aria-label="Mes anterior"
              className="aurora-hover flex h-11 w-11 items-center justify-center rounded-lg text-muted hover:bg-elevated hover:text-primary"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <span className="min-w-[112px] text-center text-sm font-bold text-primary">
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

          <button
            type="button"
            onClick={() => openTransfer('in', null)}
            className="btn-primary flex h-11 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold sm:text-sm"
          >
            <ArrowUpRight className="h-4 w-4" />
            <span>Aportar</span>
          </button>

          <button
            type="button"
            onClick={() => openTransfer('out', null)}
            className="aurora-hover flex h-11 items-center gap-1.5 rounded-xl border border-subtle bg-card px-3.5 text-xs font-semibold text-primary hover:bg-elevated sm:text-sm"
          >
            <ArrowDownLeft className="h-4 w-4 text-danger" />
            <span>Retirar</span>
          </button>
        </div>
      </div>

      {/* Vault KPI Cards */}
      <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-2xl border border-vault/40 bg-card p-5">
          <span className="flex items-center gap-2 text-xs font-semibold text-muted">
            <PiggyBank className="h-4 w-4 text-vault" />
            Ahorro acumulado histórico
          </span>
          <p className="money mt-1.5 text-3xl font-extrabold text-vault">
            {formatMoney(data.cumulative_savings, currency, { privacy: privacyMode })}
          </p>
          <p className="mt-1 text-xs text-muted">
            Acumulado(n) = Acumulado(n−1) + Aportes(n) − Retiros(n)
          </p>
        </div>

        <div className="rounded-2xl border border-subtle bg-card p-5">
          <span className="flex items-center gap-2 text-xs font-semibold text-muted">
            <Target className="h-4 w-4 text-brand" />
            Asignado a metas
          </span>
          <p className="money mt-1.5 text-2xl font-extrabold text-brand">
            {formatMoney(data.total_assigned_to_goals, currency, { privacy: privacyMode })}
          </p>
          <p className="mt-1 text-xs text-muted">
            {data.goals.length} meta(s) activa(s)
          </p>
        </div>

        <div className="rounded-2xl border border-subtle bg-card p-5">
          <span className="flex items-center gap-2 text-xs font-semibold text-muted">
            <TrendingUp className="h-4 w-4 text-income" />
            Ahorro libre (sin asignar)
          </span>
          <p className="money mt-1.5 text-2xl font-extrabold text-income">
            {formatMoney(data.unassigned_savings, currency, { privacy: privacyMode })}
          </p>
          <p className="mt-1 text-xs text-muted">
            Disponible para asignar a futuras metas
          </p>
        </div>
      </section>

      {/* Assisted Month Close + Cumulative Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Cierre Mensual Asistido */}
        <section className="rounded-2xl border border-subtle bg-card p-5 lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-primary">Cierre de {sel.label}</h2>
              <p className="text-xs text-muted">
                {sel.is_closed
                  ? 'Mes bloqueado para proteger tu histórico'
                  : 'Consolida tu excedente sobre el ahorro acumulado'}
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
                sel.is_closed
                  ? 'bg-vault/15 text-vault'
                  : 'bg-income/15 text-income'
              }`}
            >
              {sel.is_closed ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
              {sel.is_closed ? 'Cerrado' : 'Abierto'}
            </span>
          </div>

          <div className="money grid grid-cols-2 gap-2.5 rounded-xl bg-elevated/60 p-3.5 text-xs">
            <div>
              <span className="block text-[11px] text-muted">Ingresos del mes</span>
              <span className="font-bold text-income">
                +{formatMoney(sel.total_income, currency, { privacy: privacyMode })}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-muted">Gastos del mes</span>
              <span className="font-bold text-danger">
                {Number(sel.total_expense) > 0
                  ? formatMoney(-Number(sel.total_expense), currency, { privacy: privacyMode })
                  : formatMoney(0, currency, { privacy: privacyMode })}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-muted">Aportes ya hechos</span>
              <span className="font-bold text-vault">
                +{formatMoney(sel.savings_in, currency, { privacy: privacyMode })}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-muted">Retiros del mes</span>
              <span className="font-bold text-muted">
                {formatMoney(sel.savings_out, currency, { privacy: privacyMode })}
              </span>
            </div>
          </div>

          {sel.is_closed ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-vault/30 bg-vault/10 p-3.5">
                <p className="text-xs font-semibold text-vault">
                  Ahorro consolidado en {sel.label}:{' '}
                  <span className="money font-extrabold">
                    {formatMoney(sel.net_saved_month, currency, { signed: true, privacy: privacyMode })}
                  </span>
                </p>
                <p className="mt-1 text-[11px] text-muted">
                  Si necesitas editar un movimiento de este mes, reábrelo; al volver a cerrar se recalcularán este mes y los siguientes sin duplicar ahorro.
                </p>
              </div>
              <button
                type="button"
                disabled={closingBusy}
                onClick={handleReopenMonth}
                className="aurora-hover flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-subtle bg-elevated text-sm font-semibold text-primary hover:border-brand hover:text-brand disabled:opacity-60"
              >
                <LockOpen className="h-4 w-4" />
                <span>{closingBusy ? 'Reabriendo...' : `Reabrir ${sel.label}`}</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleCloseMonth} className="space-y-3">
              <div className="rounded-xl bg-elevated/60 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-muted">Excedente sugerido</span>
                <span className="money font-extrabold text-vault">
                  {formatMoney(sel.suggested_surplus, currency, { privacy: privacyMode })}
                </span>
              </div>

              {Number(sel.raw_surplus) < 0 && (
                <p className="text-[11px] text-warning font-medium">
                  El excedente del mes es negativo; se sugiere cerrar en $0 sin aportar.
                </p>
              )}

              <div>
                <label htmlFor="close-deposit" className="mb-1 block text-xs font-semibold text-muted">
                  Monto a aportar al cerrar
                </label>
                <input
                  id="close-deposit"
                  type="text"
                  inputMode="decimal"
                  value={closeDeposit}
                  onChange={(e) => setCloseDeposit(e.target.value)}
                  className="money h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm font-bold text-primary focus:border-brand focus:outline-none"
                />
              </div>

              {Number(closeDeposit.replace(',', '.')) > 0 && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="close-acc" className="mb-1 block text-xs font-semibold text-muted">
                      Cuenta asociada
                    </label>
                    <select
                      id="close-acc"
                      value={closeAccountId}
                      onChange={(e) => setCloseAccountId(e.target.value)}
                      className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-xs text-primary focus:border-brand focus:outline-none"
                    >
                      {operationalAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="close-goal" className="mb-1 block text-xs font-semibold text-muted">
                      Meta (opcional)
                    </label>
                    <select
                      id="close-goal"
                      value={closeGoalId}
                      onChange={(e) => setCloseGoalId(e.target.value)}
                      className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-xs text-primary focus:border-brand focus:outline-none"
                    >
                      <option value="">Ahorro general</option>
                      {data.goals.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={closingBusy}
                className="btn-primary flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold disabled:opacity-60"
              >
                <Lock className="h-4 w-4" />
                <span>{closingBusy ? 'Cerrando mes...' : 'Cerrar mes y acumular'}</span>
              </button>
            </form>
          )}
        </section>

        {/* Cumulative Savings Evolution SVG Chart */}
        <section className="rounded-2xl border border-subtle bg-card p-5 lg:col-span-7 flex flex-col justify-between">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-primary">Evolución del ahorro acumulado</h2>
              <p className="text-xs text-muted">
                Barras: aporte neto mensual · Línea: saldo acumulado histórico
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold">
              <span className="flex items-center gap-1.5 text-brand">
                <span className="h-2.5 w-2.5 rounded-xs bg-brand/40" />
                Mes
              </span>
              <span className="flex items-center gap-1.5 text-vault">
                <span className="h-2.5 w-2.5 rounded-full bg-vault" />
                Acumulado
              </span>
            </div>
          </div>

          <div className="w-full">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="h-52 w-full overflow-visible"
              role="img"
              aria-label="Gráfica de evolución de la Caja de Ahorros"
            >
              {/* Grid lines */}
              {[0, 0.5, 1].map((ratio) => {
                const y = padTop + plotH * (1 - ratio)
                return (
                  <line
                    key={ratio}
                    x1={padX}
                    x2={chartW - padX}
                    y1={y}
                    y2={y}
                    stroke="var(--border-subtle)"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                )
              })}

              {/* Monthly net bars */}
              {evolution.map((item, idx) => {
                const xCenter = evolution.length === 1 ? padX + plotW / 2 : padX + idx * stepX
                const barVal = Math.max(0, Number(item.net_saved_month))
                const barH = (barVal / maxCum) * plotH
                const barW = Math.min(28, Math.max(12, plotW / Math.max(evolution.length * 2.2, 6)))
                return (
                  <g key={`${item.year}-${item.month}`}>
                    <rect
                      x={xCenter - barW / 2}
                      y={padTop + plotH - barH}
                      width={barW}
                      height={Math.max(2, barH)}
                      rx={4}
                      fill="var(--brand)"
                      opacity={item.is_closed ? 0.55 : 0.28}
                    />
                    <text
                      x={xCenter}
                      y={chartH - 10}
                      textAnchor="middle"
                      fontSize="10"
                      fill="var(--text-muted)"
                    >
                      {item.label.split(' ')[0]}
                    </text>
                  </g>
                )
              })}

              {/* Cumulative line */}
              {evolution.length > 1 && (
                <polyline
                  fill="none"
                  stroke="var(--vault)"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={linePoints}
                />
              )}

              {/* Cumulative nodes */}
              {evolution.map((item, idx) => {
                const x = evolution.length === 1 ? padX + plotW / 2 : padX + idx * stepX
                const val = Math.max(0, Number(item.cumulative_savings))
                const y = padTop + plotH - (val / maxCum) * plotH
                return (
                  <circle
                    key={`pt-${item.year}-${item.month}`}
                    cx={x}
                    cy={y}
                    r={item.year === year && item.month === month ? 5.5 : 4}
                    fill="var(--vault)"
                    stroke="var(--bg-card)"
                    strokeWidth="2"
                  />
                )
              })}
            </svg>
          </div>
        </section>
      </div>

      {/* Goals Section */}
      <section className="rounded-2xl border border-subtle bg-card p-5">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-primary">Metas y bolsillos de ahorro</h2>
            <p className="text-xs text-muted">
              La suma asignada a metas nunca supera tu ahorro acumulado
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenNewGoal}
            className="btn-primary flex h-11 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold"
          >
            <Plus className="h-4 w-4" />
            <span>Nueva meta</span>
          </button>
        </div>

        {data.goals.length === 0 ? (
          <p className="rounded-xl border border-dashed border-subtle bg-elevated/40 p-6 text-center text-sm text-muted">
            Crea una meta (Fondo de emergencia, Viaje, Equipo) para seguir tu progreso con barra visual.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {data.goals.map((goal) => {
              const pct = Math.max(0, Number(goal.progress_pct))
              const barWidth = Math.min(100, pct)
              const softBg = COLOR_SOFT_BG_CLASS[goal.color] || COLOR_SOFT_BG_CLASS.vault
              const barClass = COLOR_BAR_CLASS[goal.color] || COLOR_BAR_CLASS.vault
              return (
                <div
                  key={goal.id}
                  className="rounded-xl border border-subtle bg-elevated/50 p-4 space-y-3"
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
                          {formatMoney(goal.current_amount, currency, { privacy: privacyMode })} /{' '}
                          {formatMoney(goal.target_amount, currency, { privacy: privacyMode })}
                        </p>
                      </div>
                    </div>
                    <span className="money shrink-0 rounded-lg bg-vault/15 px-2 py-1 text-xs font-bold text-vault">
                      {pct.toFixed(1)}%
                    </span>
                  </div>

                  <div
                    className="h-2.5 w-full overflow-hidden rounded-full bg-subtle/70"
                    role="progressbar"
                    aria-valuenow={Math.round(barWidth)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className={`h-full rounded-full ${barClass} transition-all duration-300`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="money text-[11px] text-muted">
                      Falta:{' '}
                      <strong className="text-primary">
                        {formatMoney(goal.remaining_amount, currency, { privacy: privacyMode })}
                      </strong>
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openTransfer('in', goal.id)}
                        className="aurora-hover h-9 rounded-lg bg-vault/15 px-2.5 text-xs font-semibold text-vault hover:bg-vault/25"
                      >
                        + Aportar
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditGoal(goal)}
                        aria-label={`Editar ${goal.name}`}
                        className="aurora-hover flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-card hover:text-primary"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteGoal(goal)}
                        aria-label={`Eliminar ${goal.name}`}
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

      {/* Historical Evolution Table */}
      <section className="rounded-2xl border border-subtle bg-card p-5">
        <h2 className="mb-4 text-base font-bold text-primary">Historial mes a mes</h2>

        {/* Mobile Cards (<768px) */}
        <div className="space-y-2.5 md:hidden">
          {evolution.map((row) => (
            <div
              key={`${row.year}-${row.month}`}
              className="rounded-xl border border-subtle bg-elevated/50 p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-primary">{row.label}</span>
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                    row.is_closed ? 'bg-vault/15 text-vault' : 'bg-elevated text-muted'
                  }`}
                >
                  {row.is_closed ? 'Cerrado' : 'Abierto'}
                </span>
              </div>
              <div className="money grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="block text-[11px] text-muted">Ahorro mes</span>
                  <span className="font-bold text-brand">
                    {formatMoney(row.net_saved_month, currency, { signed: true, privacy: privacyMode })}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-muted">Acumulado</span>
                  <span className="font-bold text-vault">
                    {formatMoney(row.cumulative_savings, currency, { privacy: privacyMode })}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-muted">% ahorrado</span>
                  <span className="font-bold text-income">
                    {row.savings_rate_pct !== null ? `${row.savings_rate_pct}%` : '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-muted">Ingresos / Gastos</span>
                  <span className="font-medium text-muted">
                    {formatMoney(row.income, currency, { privacy: privacyMode })} /{' '}
                    {formatMoney(row.expense, currency, { privacy: privacyMode })}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-subtle text-xs text-muted">
                <th className="py-2.5 pr-3 font-semibold">Mes</th>
                <th className="py-2.5 px-3 text-right font-semibold">Ingresos</th>
                <th className="py-2.5 px-3 text-right font-semibold">Gastos</th>
                <th className="py-2.5 px-3 text-right font-semibold">Ahorro mes</th>
                <th className="py-2.5 px-3 text-right font-semibold">% ahorrado</th>
                <th className="py-2.5 px-3 text-right font-semibold">Acumulado</th>
                <th className="py-2.5 pl-3 text-right font-semibold">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {evolution.map((row) => (
                <tr key={`${row.year}-${row.month}`} className="aurora-hover hover:bg-elevated/50">
                  <td className="py-3 pr-3 font-semibold text-primary">{row.label}</td>
                  <td className="money py-3 px-3 text-right text-income">
                    +{formatMoney(row.income, currency, { privacy: privacyMode })}
                  </td>
                  <td className="money py-3 px-3 text-right text-danger">
                    {Number(row.expense) > 0
                      ? formatMoney(-Number(row.expense), currency, { privacy: privacyMode })
                      : formatMoney(0, currency, { privacy: privacyMode })}
                  </td>
                  <td className="money py-3 px-3 text-right font-semibold text-brand">
                    {formatMoney(row.net_saved_month, currency, { signed: true, privacy: privacyMode })}
                  </td>
                  <td className="money py-3 px-3 text-right font-semibold text-income">
                    {row.savings_rate_pct !== null ? `${row.savings_rate_pct}%` : '—'}
                  </td>
                  <td className="money py-3 px-3 text-right font-extrabold text-vault">
                    {formatMoney(row.cumulative_savings, currency, { privacy: privacyMode })}
                  </td>
                  <td className="py-3 pl-3 text-right">
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-bold ${
                        row.is_closed ? 'bg-vault/15 text-vault' : 'bg-elevated text-muted'
                      }`}
                    >
                      {row.is_closed ? 'Cerrado' : 'Abierto'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Transfer Modal (Aportar / Retirar) */}
      <Modal
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title={transferDir === 'in' ? 'Aportar a Caja de Ahorros' : 'Retirar de Caja de Ahorros'}
        subtitle="El ahorro es un apartado: no altera el saldo de la cuenta pero sí actualiza tu Disponible Real"
      >
        <form onSubmit={handleTransferSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sv-amount" className="mb-1.5 block text-xs font-semibold text-muted">
                Monto
              </label>
              <input
                id="sv-amount"
                type="text"
                inputMode="decimal"
                required
                autoFocus
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                placeholder="Ej. 200000"
                className="money h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-base font-bold text-primary focus:border-brand focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="sv-date" className="mb-1.5 block text-xs font-semibold text-muted">
                Fecha
              </label>
              <input
                id="sv-date"
                type="date"
                required
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm text-primary focus:border-brand focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sv-acc" className="mb-1.5 block text-xs font-semibold text-muted">
                Cuenta operativa
              </label>
              <select
                id="sv-acc"
                required
                value={transferAccountId}
                onChange={(e) => setTransferAccountId(e.target.value)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
              >
                {operationalAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sv-goal" className="mb-1.5 block text-xs font-semibold text-muted">
                Meta (opcional)
              </label>
              <select
                id="sv-goal"
                value={transferGoalId}
                onChange={(e) => setTransferGoalId(e.target.value)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
              >
                <option value="">Ahorro general</option>
                {data.goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="sv-desc" className="mb-1.5 block text-xs font-semibold text-muted">
              Nota (opcional)
            </label>
            <input
              id="sv-desc"
              type="text"
              value={transferDesc}
              onChange={(e) => setTransferDesc(e.target.value)}
              placeholder={transferDir === 'in' ? 'Ej. Ahorro fin de semana' : 'Ej. Emergencia médica'}
              className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm text-primary focus:border-brand focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTransferOpen(false)}
              className="aurora-hover h-11 rounded-xl border border-subtle bg-elevated px-4 text-sm font-semibold text-muted hover:text-primary"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={transferBusy}
              className="btn-primary h-11 rounded-xl px-5 text-sm font-semibold disabled:opacity-60"
            >
              {transferBusy
                ? 'Guardando...'
                : transferDir === 'in'
                  ? 'Confirmar aporte'
                  : 'Confirmar retiro'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
