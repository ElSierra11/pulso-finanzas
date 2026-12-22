import { CreditCard, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import { COLOR_SOFT_BG_CLASS, ICON_OPTIONS, LucideIcon } from '../components/ui/LucideIcon'
import { Modal } from '../components/ui/Modal'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type { Account, AccountType, SemanticColor } from '../types'
import { formatMoney } from '../utils/format'

interface AccountsPageProps {
  accounts: Account[]
  onChanged: () => void
}

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Efectivo',
  bank: 'Banco',
  wallet: 'Billetera digital',
  card: 'Tarjeta de crédito',
}

const COLOR_OPTIONS: { id: SemanticColor; label: string }[] = [
  { id: 'brand', label: 'Aurora' },
  { id: 'income', label: 'Verde' },
  { id: 'vault', label: 'Cian' },
  { id: 'danger', label: 'Coral' },
  { id: 'info', label: 'Azul' },
]

export function AccountsPage({ accounts, onChanged }: AccountsPageProps) {
  const { currency, privacyMode } = useAuth()
  const { pushToast } = useToast()

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Account | null>(null)

  const [name, setName] = useState('')
  const [accountType, setAccountType] = useState<AccountType>('bank')
  const [initialBalance, setInitialBalance] = useState('0')
  const [creditLimit, setCreditLimit] = useState('')
  const [cutoffDay, setCutoffDay] = useState('')
  const [paymentDay, setPaymentDay] = useState('')
  const [icon, setIcon] = useState('landmark')
  const [color, setColor] = useState<SemanticColor>('brand')
  const [submitting, setSubmitting] = useState(false)

  function openCreate() {
    setEditing(null)
    setName('')
    setAccountType('bank')
    setInitialBalance('0')
    setCreditLimit('')
    setCutoffDay('')
    setPaymentDay('')
    setIcon('landmark')
    setColor('brand')
    setModalOpen(true)
  }

  function openEdit(acc: Account) {
    setEditing(acc)
    setName(acc.name)
    setAccountType(acc.account_type)
    setInitialBalance(acc.initial_balance)
    setCreditLimit(acc.credit_limit || '')
    setCutoffDay(acc.cutoff_day ? String(acc.cutoff_day) : '')
    setPaymentDay(acc.payment_day ? String(acc.payment_day) : '')
    setIcon(acc.icon || 'wallet')
    setColor(acc.color || 'brand')
    setModalOpen(true)
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    try {
      const payload: Partial<Account> = {
        name: name.trim(),
        account_type: accountType,
        initial_balance: (initialBalance || '0').replace(',', '.'),
        icon,
        color,
        credit_limit:
          accountType === 'card' && creditLimit ? creditLimit.replace(',', '.') : null,
        cutoff_day: accountType === 'card' && cutoffDay ? Number(cutoffDay) : null,
        payment_day: accountType === 'card' && paymentDay ? Number(paymentDay) : null,
      }
      if (editing) {
        await api.updateAccount(editing.id, payload)
        pushToast({ level: 'success', title: 'Cuenta actualizada', message: `"${name.trim()}" guardada.` })
      } else {
        await api.createAccount(payload)
        pushToast({ level: 'success', title: 'Cuenta creada', message: `"${name.trim()}" lista para usar.` })
      }
      setModalOpen(false)
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'Error al guardar cuenta',
        message: err instanceof ApiError ? err.message : 'Verifica los datos.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(acc: Account) {
    if (!window.confirm(`¿Eliminar la cuenta "${acc.name}"?`)) return
    try {
      await api.deleteAccount(acc.id)
      pushToast({ level: 'info', title: 'Cuenta eliminada', message: `"${acc.name}" fue eliminada.` })
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo eliminar',
        message: err instanceof ApiError ? err.message : 'La cuenta tiene movimientos asociados.',
      })
    }
  }

  const operational = accounts.filter((a) => a.account_type !== 'card')
  const cards = accounts.filter((a) => a.account_type === 'card')

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-primary sm:text-2xl">
            Cuentas y tarjetas
          </h1>
          <p className="text-xs text-muted sm:text-sm">
            Saldos calculados en tiempo real desde tus movimientos
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="btn-primary flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold"
        >
          <Plus className="h-4 w-4" />
          <span>Nueva cuenta</span>
        </button>
      </div>

      {/* Operational Accounts */}
      <section className="space-y-3">
        <h2 className="text-sm font-bold text-muted uppercase tracking-wider">
          Cuentas operativas
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {operational.map((acc) => {
            const bal = Number(acc.current_balance)
            const badgeClass = COLOR_SOFT_BG_CLASS[acc.color] || COLOR_SOFT_BG_CLASS.brand
            return (
              <div
                key={acc.id}
                className="rounded-2xl border border-subtle bg-card p-4 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${badgeClass}`}
                    >
                      <LucideIcon name={acc.icon} className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-primary">{acc.name}</h3>
                      <p className="text-xs text-muted">{ACCOUNT_TYPE_LABELS[acc.account_type]}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => openEdit(acc)}
                      aria-label={`Editar ${acc.name}`}
                      className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-primary"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(acc)}
                      aria-label={`Eliminar ${acc.name}`}
                      className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-danger"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <span className="text-xs text-muted">Saldo actual</span>
                  <p
                    className={`money mt-0.5 text-2xl font-extrabold ${
                      bal < 0 ? 'text-danger' : 'text-income'
                    }`}
                  >
                    {formatMoney(bal, currency, { privacy: privacyMode })}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Credit Cards */}
      <section className="space-y-3">
        <h2 className="text-sm font-bold text-muted uppercase tracking-wider">
          Tarjetas de crédito
        </h2>
        {cards.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-subtle bg-card p-6 text-center text-sm text-muted">
            No tienes tarjetas registradas. Puedes crear una con cupo y fechas de corte y pago.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {cards.map((card) => {
              const debt = Number(card.current_balance)
              const limit = card.credit_limit ? Number(card.credit_limit) : 0
              const pct = limit > 0 ? Math.min(100, Math.max(0, (debt / limit) * 100)) : 0
              return (
                <div
                  key={card.id}
                  className="rounded-2xl border border-subtle bg-card p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-danger/15 text-danger">
                        <CreditCard className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold text-primary">{card.name}</h3>
                        <p className="text-xs text-muted">
                          {card.cutoff_day ? `Corte día ${card.cutoff_day}` : 'Sin corte'}
                          {card.payment_day ? ` · Pago día ${card.payment_day}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => openEdit(card)}
                        aria-label={`Editar ${card.name}`}
                        className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-primary"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(card)}
                        aria-label={`Eliminar ${card.name}`}
                        className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-danger"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs text-muted">Deuda actual</span>
                      {limit > 0 && (
                        <span className="money text-xs text-muted">
                          Cupo: {formatMoney(limit, currency, { privacy: privacyMode })}
                        </span>
                      )}
                    </div>
                    <p
                      className={`money mt-0.5 text-2xl font-extrabold ${
                        debt > 0 ? 'text-danger' : 'text-income'
                      }`}
                    >
                      {formatMoney(debt, currency, { privacy: privacyMode })}
                    </p>
                  </div>

                  {limit > 0 && (
                    <div className="space-y-1">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
                        <div
                          className={`h-full rounded-full ${
                            pct >= 90 ? 'bg-danger' : pct >= 70 ? 'bg-warning' : 'bg-brand'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="money text-[11px] text-muted">
                        Uso del cupo: <strong className="text-primary">{pct.toFixed(0)}%</strong>
                      </p>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Account Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar cuenta' : 'Nueva cuenta'}
        subtitle={
          accountType === 'card'
            ? 'En tarjetas, el saldo inicial representa tu deuda inicial positiva'
            : 'Define el tipo y el saldo inicial de la cuenta'
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="acc-name" className="mb-1.5 block text-xs font-semibold text-muted">
              Nombre
            </label>
            <input
              id="acc-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Bancolombia Ahorros"
              className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm text-primary focus:border-brand focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="acc-type" className="mb-1.5 block text-xs font-semibold text-muted">
                Tipo de cuenta
              </label>
              <select
                id="acc-type"
                value={accountType}
                onChange={(e) => setAccountType(e.target.value as AccountType)}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
              >
                <option value="cash">Efectivo</option>
                <option value="bank">Banco</option>
                <option value="wallet">Billetera digital</option>
                <option value="card">Tarjeta de crédito</option>
              </select>
            </div>
            <div>
              <label htmlFor="acc-init" className="mb-1.5 block text-xs font-semibold text-muted">
                {accountType === 'card' ? 'Deuda inicial (positiva)' : 'Saldo inicial'}
              </label>
              <input
                id="acc-init"
                type="text"
                inputMode="decimal"
                value={initialBalance}
                onChange={(e) => setInitialBalance(e.target.value)}
                className="money h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm font-bold text-primary focus:border-brand focus:outline-none"
              />
            </div>
          </div>

          {accountType === 'card' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="acc-limit" className="mb-1.5 block text-xs font-semibold text-muted">
                  Cupo total
                </label>
                <input
                  id="acc-limit"
                  type="text"
                  inputMode="decimal"
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(e.target.value)}
                  placeholder="2000000"
                  className="money h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="acc-cut" className="mb-1.5 block text-xs font-semibold text-muted">
                  Día de corte
                </label>
                <input
                  id="acc-cut"
                  type="number"
                  min={1}
                  max={31}
                  value={cutoffDay}
                  onChange={(e) => setCutoffDay(e.target.value)}
                  placeholder="15"
                  className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="acc-pay" className="mb-1.5 block text-xs font-semibold text-muted">
                  Día de pago
                </label>
                <input
                  id="acc-pay"
                  type="number"
                  min={1}
                  max={31}
                  value={paymentDay}
                  onChange={(e) => setPaymentDay(e.target.value)}
                  placeholder="30"
                  className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus:border-brand focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <span className="mb-1.5 block text-xs font-semibold text-muted">Color</span>
            <div className="grid grid-cols-5 gap-1.5">
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setColor(c.id)}
                  className={`aurora-hover h-11 rounded-xl border text-xs font-semibold ${
                    color === c.id
                      ? 'border-brand bg-brand/15 text-brand'
                      : 'border-subtle bg-elevated text-muted'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-semibold text-muted">Icono</span>
            <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">
              {ICON_OPTIONS.slice(0, 16).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setIcon(key)}
                  aria-label={`Icono ${key}`}
                  className={`aurora-hover flex h-11 items-center justify-center rounded-xl border ${
                    icon === key
                      ? 'border-brand bg-brand/15 text-brand'
                      : 'border-subtle bg-elevated text-muted'
                  }`}
                >
                  <LucideIcon name={key} className="h-4 w-4" />
                </button>
              ))}
            </div>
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
              {submitting ? 'Guardando...' : editing ? 'Actualizar' : 'Crear cuenta'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
