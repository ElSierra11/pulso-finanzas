import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Gauge,
  OctagonAlert,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import { COLOR_SOFT_BG_CLASS, LucideIcon } from '../components/ui/LucideIcon'
import { Modal } from '../components/ui/Modal'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type { Category, CategoryBudgetItem } from '../types'
import { formatMoney, MONTH_LABELS_ES } from '../utils/format'

interface BudgetsPageProps {
  budgets: CategoryBudgetItem[]
  categories: Category[]
  year: number
  month: number
  onChangeMonth: (year: number, month: number) => void
  onChanged: () => void
  onOpenCategories: () => void
}

export function BudgetsPage({
  budgets,
  categories,
  year,
  month,
  onChangeMonth,
  onChanged,
  onOpenCategories,
}: BudgetsPageProps) {
  const { currency, privacyMode, minAvailableThreshold, updatePreferences } = useAuth()
  const { pushToast } = useToast()

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<CategoryBudgetItem | null>(null)
  const [categoryId, setCategoryId] = useState('')
  const [amount, setAmount] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const [thresholdInput, setThresholdInput] = useState(minAvailableThreshold)
  const [savingThreshold, setSavingThreshold] = useState(false)

  useEffect(() => {
    setThresholdInput(minAvailableThreshold)
  }, [minAvailableThreshold])

  const expenseCategories = categories.filter((c) => c.kind === 'expense')
  const usedCategoryIds = new Set(budgets.map((b) => b.category))
  const availableCategories = expenseCategories.filter((c) => !usedCategoryIds.has(c.id))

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
    setCategoryId(availableCategories[0] ? String(availableCategories[0].id) : '')
    setAmount('')
    setModalOpen(true)
  }

  function openEdit(item: CategoryBudgetItem) {
    setEditing(item)
    setCategoryId(String(item.category))
    setAmount(item.amount)
    setModalOpen(true)
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const cleanAmount = amount.replace(/\s+/g, '').replace(',', '.')
    if (!cleanAmount || Number(cleanAmount) <= 0) {
      pushToast({ level: 'danger', title: 'Límite inválido', message: 'Ingresa un límite mayor a cero.' })
      return
    }
    setSubmitting(true)
    try {
      if (editing) {
        await api.updateBudget(editing.id, { amount: cleanAmount })
        pushToast({
          level: 'success',
          title: 'Presupuesto actualizado',
          message: `Límite actualizado para ${editing.category_name}.`,
        })
      } else {
        if (!categoryId) {
          pushToast({ level: 'danger', title: 'Falta categoría', message: 'Selecciona una categoría.' })
          return
        }
        await api.createBudget({
          category: Number(categoryId),
          year,
          month,
          amount: cleanAmount,
        })
        pushToast({
          level: 'success',
          title: 'Presupuesto creado',
          message: 'Tu límite mensual ya está activo con alertas automáticas.',
        })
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

  async function handleDelete(item: CategoryBudgetItem) {
    if (!window.confirm(`¿Eliminar el presupuesto de "${item.category_name}" en este mes?`)) return
    try {
      await api.deleteBudget(item.id)
      pushToast({
        level: 'info',
        title: 'Presupuesto eliminado',
        message: `Se quitó el límite de ${item.category_name}.`,
      })
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'Error al eliminar',
        message: err instanceof ApiError ? err.message : 'Intenta nuevamente.',
      })
    }
  }

  async function handleSaveMinThreshold(e: FormEvent) {
    e.preventDefault()
    const clean = (thresholdInput || '0').replace(/\s+/g, '').replace(',', '.')
    setSavingThreshold(true)
    try {
      await updatePreferences({ min_available_threshold: clean })
      pushToast({
        level: 'success',
        title: 'Alerta actualizada',
        message:
          Number(clean) > 0
            ? `Te avisaremos si tu Disponible Real baja de ${formatMoney(clean, currency)}.`
            : 'Alerta de Disponible Real mínimo desactivada.',
      })
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'Valor inválido',
        message: err instanceof ApiError ? err.message : 'Ingresa un monto válido (>= 0).',
      })
    } finally {
      setSavingThreshold(false)
    }
  }

  const totalLimit = budgets.reduce((acc, b) => acc + Number(b.amount), 0)
  const totalSpent = budgets.reduce((acc, b) => acc + Number(b.spent), 0)
  const totalPct = totalLimit > 0 ? (totalSpent / totalLimit) * 100 : 0

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-primary sm:text-2xl">
            Presupuestos y alertas
          </h1>
          <p className="text-xs text-muted sm:text-sm">
            El mes nuevo copia automáticamente tus límites del mes anterior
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
            disabled={availableCategories.length === 0}
            className="btn-primary flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>Nuevo límite</span>
          </button>
        </div>
      </div>

      {/* Top Summary + Min Disponible Real Alert Setting */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-2xl border border-subtle bg-card p-5 lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-muted">Presupuesto global del mes</span>
              <p className="money mt-0.5 text-2xl font-extrabold text-primary">
                {formatMoney(totalSpent, currency, { privacy: privacyMode })}{' '}
                <span className="text-sm font-semibold text-muted">
                  / {formatMoney(totalLimit, currency, { privacy: privacyMode })}
                </span>
              </p>
            </div>
            <span
              className={`money rounded-xl px-3 py-1.5 text-xs font-bold ${
                totalPct >= 100
                  ? 'bg-danger/15 text-danger'
                  : totalPct >= 75
                    ? 'bg-warning/15 text-warning'
                    : 'bg-brand/15 text-brand'
              }`}
            >
              {totalPct.toFixed(1)}%
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-subtle/70">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                totalPct >= 100 ? 'bg-danger' : totalPct >= 75 ? 'bg-warning' : 'bg-brand'
              }`}
              style={{ width: `${Math.min(100, totalPct)}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>Violeta &lt; umbral · Ámbar preventivo · Rojo ≥ 100%</span>
            <button
              type="button"
              onClick={onOpenCategories}
              className="aurora-hover font-semibold text-brand hover:underline"
            >
              Ajustar umbrales por categoría
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSaveMinThreshold}
          className="rounded-2xl border border-subtle bg-card p-5 lg:col-span-5 flex flex-col justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-warning/15 text-warning">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-primary">Alerta de Disponible Real bajo</h2>
              <p className="text-xs text-muted">
                Recibe un Toast preventivo si tu Disponible Real baja de este monto
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              inputMode="decimal"
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
              placeholder="Ej. 300000"
              aria-label="Mínimo de Disponible Real"
              className="money h-11 min-w-0 flex-1 rounded-xl border border-subtle bg-elevated px-3 text-sm font-bold text-primary focus:border-brand focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingThreshold}
              className="btn-primary h-11 shrink-0 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
            >
              {savingThreshold ? '...' : 'Guardar'}
            </button>
          </div>
        </form>
      </div>

      {/* Category Budget Cards */}
      {budgets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-subtle bg-card p-8 text-center">
          <Gauge className="mx-auto mb-2 h-8 w-8 text-brand" />
          <p className="text-sm font-bold text-primary">Sin presupuestos en {MONTH_LABELS_ES[month - 1]}</p>
          <p className="mt-1 text-xs text-muted">
            Define un límite mensual por categoría para activar las barras de semáforo y alertas Toast al 75% y 100%.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {budgets.map((b) => {
            const pct = Number(b.progress_pct)
            const barWidth = Math.min(100, Math.max(0, pct))
            const barClass =
              b.status === 'danger'
                ? 'bg-danger'
                : b.status === 'warning'
                  ? 'bg-warning'
                  : 'bg-brand'
            const statusTextClass =
              b.status === 'danger'
                ? 'text-danger bg-danger/15'
                : b.status === 'warning'
                  ? 'text-warning bg-warning/15'
                  : 'text-brand bg-brand/15'
            const softBg = COLOR_SOFT_BG_CLASS[b.category_color] || COLOR_SOFT_BG_CLASS.brand

            return (
              <div
                key={b.id}
                className="rounded-2xl border border-subtle bg-card p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${softBg}`}
                    >
                      <LucideIcon name={b.category_icon} className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-primary">{b.category_name}</h3>
                      <p className="text-xs text-muted">Alerta desde {b.threshold_pct}%</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(b)}
                      aria-label={`Editar presupuesto ${b.category_name}`}
                      className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-primary"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(b)}
                      aria-label={`Eliminar presupuesto ${b.category_name}`}
                      className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-danger"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <p className="money text-sm font-bold text-primary">
                    {formatMoney(b.spent, currency, { privacy: privacyMode })}{' '}
                    <span className="text-xs font-medium text-muted">
                      / {formatMoney(b.amount, currency, { privacy: privacyMode })}
                    </span>
                  </p>
                  <span
                    className={`money inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-bold ${statusTextClass}`}
                  >
                    {b.status === 'danger' && <OctagonAlert className="h-3.5 w-3.5" />}
                    {b.status === 'warning' && <AlertTriangle className="h-3.5 w-3.5" />}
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

                <p className="money text-xs text-muted">
                  {Number(b.overspent) > 0 ? (
                    <span className="font-semibold text-danger">
                      Excedido por {formatMoney(b.overspent, currency, { privacy: privacyMode })}
                    </span>
                  ) : (
                    <>
                      Te quedan{' '}
                      <strong className="text-primary">
                        {formatMoney(b.remaining, currency, { privacy: privacyMode })}
                      </strong>
                    </>
                  )}
                </p>
              </div>
            )
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Editar límite · ${editing.category_name}` : 'Nuevo presupuesto mensual'}
        subtitle={`${MONTH_LABELS_ES[month - 1]} ${year}`}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {!editing && (
            <div>
              <label htmlFor="budget-cat" className="mb-1.5 block text-xs font-semibold text-muted">
                Categoría de gasto
              </label>
              <select
                id="budget-cat"
                required
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
              >
                {availableCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (alerta {c.alert_threshold_pct}%)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="budget-amount" className="mb-1.5 block text-xs font-semibold text-muted">
              Límite mensual
            </label>
            <input
              id="budget-amount"
              type="text"
              inputMode="decimal"
              required
              autoFocus
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Ej. 450000"
              className="money h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-base font-bold text-primary focus:border-brand focus:outline-none"
            />
          </div>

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
              {submitting ? 'Guardando...' : editing ? 'Actualizar' : 'Guardar límite'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
