import { ArrowDownRight, ArrowLeftRight, ArrowUpRight, PiggyBank, Sparkles } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type {
  Account,
  Category,
  IncomeCadence,
  ParsedTransactionPreview,
  SavingsGoal,
  Transaction,
  TransactionKind,
} from '../types'
import { formatMoney, todayLocalIso } from '../utils/format'
import { Modal } from './ui/Modal'

interface TransactionModalProps {
  open: boolean
  onClose: () => void
  accounts: Account[]
  categories: Category[]
  goals: SavingsGoal[]
  editing?: Transaction | null
  prefill?: ParsedTransactionPreview | null
  defaultKind?: TransactionKind
  defaultGoalId?: number | null
  onSaved: () => void
}

const KIND_TABS: { id: TransactionKind; label: string; Icon: typeof ArrowDownRight }[] = [
  { id: 'expense', label: 'Gasto', Icon: ArrowDownRight },
  { id: 'income', label: 'Ingreso', Icon: ArrowUpRight },
  { id: 'transfer', label: 'Transfer.', Icon: ArrowLeftRight },
  { id: 'savings_in', label: 'Ahorrar', Icon: PiggyBank },
  { id: 'savings_out', label: 'Retirar', Icon: PiggyBank },
]

const CADENCE_OPTIONS: { value: IncomeCadence; label: string }[] = [
  { value: 'monthly', label: 'Mensual' },
  { value: 'weekly', label: 'Semanal' },
  { value: 'weekend', label: 'Fin de semana' },
  { value: 'occasional', label: 'Ocasional' },
]

const AUTO_SAVE_PRESETS = [10, 20, 30]

export function TransactionModal({
  open,
  onClose,
  accounts,
  categories,
  goals,
  editing,
  prefill = null,
  defaultKind = 'expense',
  defaultGoalId = null,
  onSaved,
}: TransactionModalProps) {
  const { currency, defaultAutoSavePct } = useAuth()
  const { pushAlerts, pushToast } = useToast()

  const operationalAccounts = accounts.filter((a) => a.account_type !== 'card')
  const [kind, setKind] = useState<TransactionKind>(defaultKind)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayLocalIso())
  const [accountId, setAccountId] = useState<string>('')
  const [toAccountId, setToAccountId] = useState<string>('')
  const [categoryId, setCategoryId] = useState<string>('')
  const [goalId, setGoalId] = useState<string>('')
  const [incomeCadence, setIncomeCadence] = useState<IncomeCadence>('weekend')
  const [description, setDescription] = useState('')
  const [needsReview, setNeedsReview] = useState(false)

  // Phase 2: Atomic auto-save on income
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(false)
  const [autoSavePct, setAutoSavePct] = useState(20)
  const [autoSaveGoalId, setAutoSaveGoalId] = useState('')

  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editing) {
      setKind(editing.kind)
      setAmount(editing.amount)
      setDate(editing.date)
      setAccountId(String(editing.account))
      setToAccountId(editing.to_account ? String(editing.to_account) : '')
      setCategoryId(editing.category ? String(editing.category) : '')
      setGoalId(editing.goal ? String(editing.goal) : '')
      setIncomeCadence(editing.income_cadence || 'monthly')
      setDescription(editing.description || '')
      setNeedsReview(Boolean(editing.needs_review))
      setAutoSaveEnabled(false)
    } else if (prefill) {
      setKind(prefill.kind)
      setAmount(prefill.amount || '')
      setDate(prefill.date || todayLocalIso())
      setAccountId(prefill.account ? String(prefill.account) : accounts[0] ? String(accounts[0].id) : '')
      setToAccountId('')
      setCategoryId(prefill.category ? String(prefill.category) : '')
      setGoalId('')
      setIncomeCadence(prefill.income_cadence || 'weekend')
      setDescription(prefill.description || '')
      setNeedsReview(Boolean(prefill.needs_review))
      setAutoSaveEnabled(defaultAutoSavePct > 0)
      setAutoSavePct(defaultAutoSavePct > 0 ? defaultAutoSavePct : 20)
      setAutoSaveGoalId('')
    } else {
      setKind(defaultKind)
      setAmount('')
      setDate(todayLocalIso())
      const firstAcc =
        defaultKind === 'savings_in' || defaultKind === 'savings_out'
          ? operationalAccounts[0]
          : accounts[0]
      setAccountId(firstAcc ? String(firstAcc.id) : '')
      const secondAcc = accounts.find((a) => a.id !== firstAcc?.id)
      setToAccountId(secondAcc ? String(secondAcc.id) : '')
      const firstCat = categories.find(
        (c) => c.kind === (defaultKind === 'income' ? 'income' : 'expense'),
      )
      setCategoryId(firstCat ? String(firstCat.id) : '')
      setGoalId(defaultGoalId ? String(defaultGoalId) : '')
      setIncomeCadence('weekend')
      setDescription('')
      setNeedsReview(false)
      setAutoSaveEnabled(defaultAutoSavePct > 0)
      setAutoSavePct(defaultAutoSavePct > 0 ? defaultAutoSavePct : 20)
      setAutoSaveGoalId('')
    }
  }, [open, editing, prefill, defaultKind, defaultGoalId, accounts, categories, defaultAutoSavePct])

  const filteredCategories = categories.filter((c) =>
    kind === 'income' ? c.kind === 'income' : c.kind === 'expense',
  )

  const selectableAccounts =
    kind === 'savings_in' || kind === 'savings_out' ? operationalAccounts : accounts

  const selectedAccount = accounts.find((a) => String(a.id) === accountId)
  const numericAmount = Number(amount.replace(/\s+/g, '').replace(',', '.')) || 0
  const autoSavePreview =
    !editing && kind === 'income' && autoSaveEnabled && numericAmount > 0
      ? (numericAmount * autoSavePct) / 100
      : 0

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const normalizedAmount = amount.replace(/\s+/g, '').replace(',', '.')
    if (!normalizedAmount || Number(normalizedAmount) <= 0) {
      pushToast({ level: 'danger', title: 'Monto inválido', message: 'Ingresa un monto mayor a cero.' })
      return
    }
    if (!accountId) {
      pushToast({ level: 'danger', title: 'Falta cuenta', message: 'Selecciona una cuenta.' })
      return
    }

    const payload: Record<string, unknown> = {
      kind,
      amount: normalizedAmount,
      date,
      account: Number(accountId),
      description: description.trim(),
      needs_review: needsReview,
    }

    if (kind === 'expense' || kind === 'income') {
      payload.category = categoryId ? Number(categoryId) : null
    }
    if (kind === 'income') {
      payload.income_cadence = incomeCadence
      if (!editing && autoSaveEnabled && autoSavePct > 0) {
        payload.auto_save_pct = autoSavePct
        if (autoSaveGoalId) {
          payload.auto_save_goal = Number(autoSaveGoalId)
        }
      }
    }
    if (kind === 'transfer') {
      payload.to_account = toAccountId ? Number(toAccountId) : null
    }
    if (kind === 'savings_in' || kind === 'savings_out') {
      payload.goal = goalId ? Number(goalId) : null
    }

    setSubmitting(true)
    try {
      const res = editing
        ? await api.updateTransaction(editing.id, payload)
        : await api.createTransaction(payload)
      pushAlerts(res.alerts, onSaved)
      onSaved()
      onClose()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo guardar',
        message: err instanceof ApiError ? err.message : 'Verifica los datos ingresados.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Editar movimiento' : 'Registrar movimiento'}
      subtitle="Saldos, presupuestos y alertas actualizados al instante"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Kind Selector */}
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
          {KIND_TABS.map(({ id, label, Icon }) => {
            const active = kind === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setKind(id)
                  if (id === 'expense' || id === 'income') {
                    const match = categories.find((c) => c.kind === id)
                    setCategoryId(match ? String(match.id) : '')
                  }
                  if (id === 'savings_in' || id === 'savings_out') {
                    const firstOp = operationalAccounts[0]
                    if (firstOp) setAccountId(String(firstOp.id))
                  }
                }}
                className={`aurora-hover flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-1.5 text-xs font-semibold ${
                  active
                    ? 'border-brand bg-brand/15 text-brand'
                    : 'border-subtle bg-elevated text-muted hover:text-primary'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            )
          })}
        </div>

        {/* Amount & Date */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="tx-amount" className="mb-1.5 block text-xs font-semibold text-muted">
              Monto
            </label>
            <input
              id="tx-amount"
              type="text"
              inputMode="decimal"
              required
              autoFocus
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Ej. 45000"
              className="money h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-base font-bold text-primary placeholder:text-muted focus:border-brand focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="tx-date" className="mb-1.5 block text-xs font-semibold text-muted">
              Fecha
            </label>
            <input
              id="tx-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm text-primary focus:border-brand focus:outline-none"
            />
          </div>
        </div>

        {/* Account & Destination / Category / Goal */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="tx-account" className="mb-1.5 block text-xs font-semibold text-muted">
              {kind === 'transfer' ? 'Cuenta origen' : 'Cuenta'}
            </label>
            <select
              id="tx-account"
              required
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
            >
              {selectableAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </div>

          {kind === 'transfer' && (
            <div>
              <label
                htmlFor="tx-to-account"
                className="mb-1.5 block text-xs font-semibold text-muted"
              >
                Cuenta destino (o tarjeta a pagar)
              </label>
              <select
                id="tx-to-account"
                required
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
              >
                <option value="">Selecciona cuenta destino</option>
                {accounts
                  .filter((a) => String(a.id) !== accountId)
                  .map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
              </select>
            </div>
          )}

          {(kind === 'expense' || kind === 'income') && (
            <div>
              <label htmlFor="tx-category" className="mb-1.5 block text-xs font-semibold text-muted">
                Categoría
              </label>
              <select
                id="tx-category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
              >
                <option value="">Sin categoría</option>
                {filteredCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {(kind === 'savings_in' || kind === 'savings_out') && (
            <div>
              <label htmlFor="tx-goal" className="mb-1.5 block text-xs font-semibold text-muted">
                Meta de ahorro (opcional)
              </label>
              <select
                id="tx-goal"
                value={goalId}
                onChange={(e) => setGoalId(e.target.value)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
              >
                <option value="">Ahorro general</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Income cadence + Atomic Auto-Save Switch (Phase 2) */}
        {kind === 'income' && (
          <>
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-muted">
                Frecuencia del ingreso
              </span>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {CADENCE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setIncomeCadence(opt.value)}
                    className={`aurora-hover h-11 rounded-xl border px-2 text-xs font-semibold ${
                      incomeCadence === opt.value
                        ? 'border-brand bg-brand/15 text-brand'
                        : 'border-subtle bg-elevated text-muted hover:text-primary'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {!editing && selectedAccount?.account_type !== 'card' && (
              <div className="rounded-xl border border-subtle bg-elevated/70 p-3.5 space-y-3">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="flex items-center gap-2 text-xs font-bold text-primary">
                    <Sparkles className="h-4 w-4 text-vault" />
                    Apartar ahorro automático al cobrar
                  </span>
                  <input
                    type="checkbox"
                    checked={autoSaveEnabled}
                    onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                    className="h-4 w-4 accent-vault"
                  />
                </label>

                {autoSaveEnabled && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {AUTO_SAVE_PRESETS.map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setAutoSavePct(pct)}
                          className={`aurora-hover h-9 rounded-lg border px-3 text-xs font-bold ${
                            autoSavePct === pct
                              ? 'border-vault bg-vault/15 text-vault'
                              : 'border-subtle bg-card text-muted'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                      <input
                        type="number"
                        min={1}
                        max={90}
                        value={autoSavePct}
                        onChange={(e) =>
                          setAutoSavePct(Math.max(1, Math.min(90, Number(e.target.value) || 1)))
                        }
                        aria-label="Porcentaje personalizado"
                        className="money h-9 w-20 rounded-lg border border-subtle bg-card px-2.5 text-xs font-bold text-primary focus:border-vault focus:outline-none"
                      />
                    </div>

                    {goals.length > 0 && (
                      <select
                        value={autoSaveGoalId}
                        onChange={(e) => setAutoSaveGoalId(e.target.value)}
                        aria-label="Asignar ahorro automático a meta"
                        className="h-10 w-full rounded-lg border border-subtle bg-card px-3 text-xs text-primary focus:border-vault focus:outline-none"
                      >
                        <option value="">Ahorro general (sin meta)</option>
                        {goals.map((g) => (
                          <option key={g.id} value={g.id}>
                            Meta: {g.name}
                          </option>
                        ))}
                      </select>
                    )}

                    {autoSavePreview > 0 && (
                      <p className="money text-xs text-vault font-semibold">
                        Se apartarán {formatMoney(autoSavePreview, currency)} automáticamente
                        (reversible junto con Deshacer).
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Description + optional Review flag */}
        <div className="space-y-2.5">
          <div>
            <label htmlFor="tx-desc" className="mb-1.5 block text-xs font-semibold text-muted">
              Descripción (opcional)
            </label>
            <input
              id="tx-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                kind === 'income'
                  ? 'Ej. Pago turno fin de semana'
                  : kind === 'transfer'
                    ? 'Ej. Pago tarjeta de crédito'
                    : 'Ej. Almuerzo con amigos'
              }
              className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm text-primary placeholder:text-muted focus:border-brand focus:outline-none"
            />
          </div>

          {(kind === 'expense' || kind === 'income') && (
            <label className="flex items-center gap-2 text-xs text-muted cursor-pointer">
              <input
                type="checkbox"
                checked={needsReview}
                onChange={(e) => setNeedsReview(e.target.checked)}
                className="h-4 w-4 accent-brand"
              />
              Enviar a bandeja de clasificación rápida (Swipe)
            </label>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="aurora-hover h-11 rounded-xl border border-subtle bg-elevated px-4 text-sm font-semibold text-muted hover:text-primary"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary h-11 rounded-xl px-5 text-sm font-semibold disabled:opacity-60"
          >
            {submitting ? 'Guardando...' : editing ? 'Actualizar' : 'Guardar movimiento'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
