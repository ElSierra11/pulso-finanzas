import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarCheck2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import { LucideIcon } from '../components/ui/LucideIcon'
import { Modal } from '../components/ui/Modal'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type {
  Account,
  Category,
  RecurringFrequency,
  RecurringKind,
  RecurringMonthResponse,
  RecurringRuleItem,
} from '../types'
import { formatMoney, formatShortDate, MONTH_LABELS_ES, todayLocalIso } from '../utils/format'

interface RecurringPageProps {
  data: RecurringMonthResponse | null
  accounts: Account[]
  categories: Category[]
  year: number
  month: number
  onChangeMonth: (year: number, month: number) => void
  onChanged: () => void
}

const FREQ_LABELS: Record<RecurringFrequency, string> = {
  monthly: 'Mensual',
  biweekly: 'Quincenal',
  weekly: 'Semanal',
}

export function RecurringPage({
  data,
  accounts,
  categories,
  year,
  month,
  onChangeMonth,
  onChanged,
}: RecurringPageProps) {
  const { currency, privacyMode } = useAuth()
  const { pushAlerts, pushToast } = useToast()

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<RecurringRuleItem | null>(null)
  const [loggingKey, setLoggingKey] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [kind, setKind] = useState<RecurringKind>('expense')
  const [amount, setAmount] = useState('')
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly')
  const [dueDay, setDueDay] = useState('5')
  const [startDate, setStartDate] = useState(todayLocalIso())
  const [accountId, setAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [active, setActive] = useState(true)
  const [submitting, setSubmitting] = useState(false)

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

  function openCreate() {
    setEditing(null)
    setName('')
    setKind('expense')
    setAmount('')
    setFrequency('monthly')
    setDueDay('5')
    setStartDate(`${year}-${String(month).padStart(2, '0')}-01`)
    setAccountId(accounts[0] ? String(accounts[0].id) : '')
    const firstCat = categories.find((c) => c.kind === 'expense')
    setCategoryId(firstCat ? String(firstCat.id) : '')
    setActive(true)
    setModalOpen(true)
  }

  function openEdit(rule: RecurringRuleItem) {
    setEditing(rule)
    setName(rule.name)
    setKind(rule.kind)
    setAmount(rule.amount)
    setFrequency(rule.frequency)
    setDueDay(String(rule.due_day))
    setStartDate(rule.start_date)
    setAccountId(String(rule.account))
    setCategoryId(rule.category ? String(rule.category) : '')
    setActive(rule.active)
    setModalOpen(true)
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const cleanAmount = amount.replace(/\s+/g, '').replace(',', '.')
    if (!cleanAmount || Number(cleanAmount) <= 0) {
      pushToast({ level: 'danger', title: 'Monto inválido', message: 'Ingresa un monto mayor a cero.' })
      return
    }
    setSubmitting(true)
    try {
      const payload = {
        name: name.trim(),
        kind,
        amount: cleanAmount,
        frequency,
        due_day: Number(dueDay) || 1,
        start_date: startDate,
        account: Number(accountId),
        category: categoryId ? Number(categoryId) : null,
        active,
      }
      if (editing) {
        await api.updateRecurring(editing.id, payload)
        pushToast({ level: 'success', title: 'Regla actualizada', message: `"${name.trim()}" guardada.` })
      } else {
        await api.createRecurring(payload)
        pushToast({ level: 'success', title: 'Regla creada', message: `"${name.trim()}" agregada a tus fijos.` })
      }
      setModalOpen(false)
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo guardar',
        message: err instanceof ApiError ? err.message : 'Verifica los datos.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(rule: RecurringRuleItem) {
    if (!window.confirm(`¿Eliminar la regla "${rule.name}"? Los pagos ya registrados se conservarán.`)) {
      return
    }
    try {
      await api.deleteRecurring(rule.id)
      pushToast({ level: 'info', title: 'Regla eliminada', message: `"${rule.name}" eliminada.` })
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'Error al eliminar',
        message: err instanceof ApiError ? err.message : 'Intenta nuevamente.',
      })
    }
  }

  async function handleLog(rule: RecurringRuleItem, period: string) {
    const key = `${rule.id}:${period}`
    setLoggingKey(key)
    try {
      const res = await api.logRecurring(rule.id, { year, month, period })
      pushAlerts(res.alerts, onChanged)
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo registrar',
        message: err instanceof ApiError ? err.message : 'Intenta nuevamente.',
      })
    } finally {
      setLoggingKey(null)
    }
  }

  const rules = data?.rules || []
  const filteredCategories = categories.filter((c) => c.kind === kind)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-primary sm:text-2xl">
            Gastos fijos y recurrentes
          </h1>
          <p className="text-xs text-muted sm:text-sm">
            Los fijos pendientes se descuentan automáticamente de tu Disponible Real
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
            onClick={openCreate}
            className="btn-primary flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold"
          >
            <Plus className="h-4 w-4" />
            <span>Nueva regla</span>
          </button>
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-subtle bg-card p-4">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
            <Clock className="h-4 w-4 text-warning" />
            Fijos pendientes en {MONTH_LABELS_ES[month - 1]} ({data?.pending_fixed_count ?? 0})
          </span>
          <p className="money mt-1 text-2xl font-extrabold text-warning">
            {formatMoney(data?.pending_fixed_expenses || '0', currency, { privacy: privacyMode })}
          </p>
        </div>
        <div className="rounded-2xl border border-subtle bg-card p-4">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
            <CheckCircle2 className="h-4 w-4 text-income" />
            Fijos ya pagados en {MONTH_LABELS_ES[month - 1]}
          </span>
          <p className="money mt-1 text-2xl font-extrabold text-income">
            {formatMoney(data?.paid_fixed_expenses || '0', currency, { privacy: privacyMode })}
          </p>
        </div>
      </div>

      {rules.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-subtle bg-card p-8 text-center">
          <CalendarCheck2 className="mx-auto mb-2 h-8 w-8 text-brand" />
          <p className="text-sm font-bold text-primary">Aún no tienes gastos fijos ni ingresos recurrentes</p>
          <p className="mt-1 text-xs text-muted">
            Registra arriendo, servicios, internet o tus ingresos fijos para marcarlos en 1 clic.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {rules.map((rule) => {
            const isIncome = rule.kind === 'income'
            return (
              <div
                key={rule.id}
                className={`rounded-2xl border border-subtle bg-card p-4 space-y-3 ${
                  !rule.active ? 'opacity-60' : ''
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                        isIncome ? 'bg-income/15 text-income' : 'bg-danger/15 text-danger'
                      }`}
                    >
                      <LucideIcon name={rule.category_icon || 'tag'} className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-sm font-bold text-primary">{rule.name}</h3>
                        <span className="rounded-md bg-elevated px-2 py-0.5 text-[11px] font-semibold text-muted">
                          {FREQ_LABELS[rule.frequency]} · Día {rule.due_day}
                        </span>
                        {!rule.active && (
                          <span className="rounded-md bg-elevated px-2 py-0.5 text-[11px] text-muted">
                            Pausada
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted">
                        {rule.account_name}
                        {rule.category_name ? ` · ${rule.category_name}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`money inline-flex items-center gap-0.5 text-base font-extrabold ${
                        isIncome ? 'text-income' : 'text-danger'
                      }`}
                    >
                      {isIncome ? (
                        <ArrowUpRight className="h-4 w-4" />
                      ) : (
                        <ArrowDownRight className="h-4 w-4" />
                      )}
                      {isIncome
                        ? formatMoney(rule.amount, currency, { signed: true, privacy: privacyMode })
                        : formatMoney(-Number(rule.amount), currency, { privacy: privacyMode })}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEdit(rule)}
                      aria-label={`Editar ${rule.name}`}
                      className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-primary"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(rule)}
                      aria-label={`Eliminar ${rule.name}`}
                      className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-danger"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Occurrences for selected month */}
                {rule.occurrences.length > 0 && (
                  <div className="flex flex-wrap gap-2 border-t border-subtle pt-3">
                    {rule.occurrences.map((occ) => {
                      const key = `${rule.id}:${occ.period}`
                      return (
                        <div
                          key={occ.period}
                          className="flex items-center justify-between gap-3 rounded-xl border border-subtle bg-elevated/60 px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-primary">
                              {formatShortDate(occ.due_date)}
                            </span>
                            <span className="ml-1.5 text-muted">({occ.period})</span>
                          </div>
                          {occ.is_paid ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-income/15 px-2.5 py-1 font-bold text-income">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {isIncome ? 'Recibido' : 'Pagado'}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={loggingKey === key}
                              onClick={() => handleLog(rule, occ.period)}
                              className="btn-primary h-9 rounded-lg px-3 text-xs font-semibold disabled:opacity-60"
                            >
                              {loggingKey === key
                                ? '...'
                                : isIncome
                                  ? 'Registrar ingreso'
                                  : 'Marcar pagado'}
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Rule Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar regla recurrente' : 'Nueva regla recurrente'}
        subtitle="Gastos fijos o ingresos periódicos"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(['expense', 'income'] as RecurringKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setKind(k)
                  const match = categories.find((c) => c.kind === k)
                  setCategoryId(match ? String(match.id) : '')
                }}
                className={`aurora-hover h-11 rounded-xl border text-xs font-semibold ${
                  kind === k
                    ? 'border-brand bg-brand/15 text-brand'
                    : 'border-subtle bg-elevated text-muted'
                }`}
              >
                {k === 'expense' ? 'Gasto fijo' : 'Ingreso recurrente'}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="rec-name" className="mb-1.5 block text-xs font-semibold text-muted">
              Nombre
            </label>
            <input
              id="rec-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Arriendo, Internet, Salario"
              className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm text-primary focus:border-brand focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rec-amount" className="mb-1.5 block text-xs font-semibold text-muted">
                Monto
              </label>
              <input
                id="rec-amount"
                type="text"
                inputMode="decimal"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Ej. 850000"
                className="money h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm font-bold text-primary focus:border-brand focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="rec-freq" className="mb-1.5 block text-xs font-semibold text-muted">
                Frecuencia
              </label>
              <select
                id="rec-freq"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
              >
                <option value="monthly">Mensual</option>
                <option value="biweekly">Quincenal</option>
                <option value="weekly">Semanal</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rec-day" className="mb-1.5 block text-xs font-semibold text-muted">
                Día de pago / cobro (1–31)
              </label>
              <input
                id="rec-day"
                type="number"
                min={1}
                max={31}
                required
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm text-primary focus:border-brand focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="rec-start" className="mb-1.5 block text-xs font-semibold text-muted">
                Fecha de inicio
              </label>
              <input
                id="rec-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm text-primary focus:border-brand focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rec-acc" className="mb-1.5 block text-xs font-semibold text-muted">
                Cuenta
              </label>
              <select
                id="rec-acc"
                required
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rec-cat" className="mb-1.5 block text-xs font-semibold text-muted">
                Categoría
              </label>
              <select
                id="rec-cat"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
              >
                <option value="">Sin categoría</option>
                {filteredCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-semibold text-primary cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="h-4 w-4 accent-brand"
            />
            Regla activa (incluir en cálculo de Disponible Real)
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="aurora-hover h-11 rounded-xl border border-subtle bg-elevated px-4 text-sm font-semibold text-muted hover:text-primary"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-primary h-11 rounded-xl px-5 text-sm font-semibold disabled:opacity-60"
            >
              {submitting ? 'Guardando...' : editing ? 'Actualizar' : 'Crear regla'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
