import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Pencil,
  PiggyBank,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import type { RefObject } from 'react'
import { api, ApiError } from '../api/client'
import { LucideIcon } from '../components/ui/LucideIcon'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type { Account, Transaction } from '../types'
import { formatMoney, formatShortDate, MONTH_LABELS_ES } from '../utils/format'

interface TransactionsPageProps {
  transactions: Transaction[]
  accounts: Account[]
  year: number
  month: number
  search: string
  kindFilter: string
  accountFilter: string
  searchRef: RefObject<HTMLInputElement | null>
  onChangeMonth: (year: number, month: number) => void
  onSearchChange: (val: string) => void
  onKindFilterChange: (val: string) => void
  onAccountFilterChange: (val: string) => void
  onNewTransaction: () => void
  onEditTransaction: (tx: Transaction) => void
  onDeleted: () => void
}

const KIND_LABELS: Record<string, string> = {
  expense: 'Gasto',
  income: 'Ingreso',
  transfer: 'Transferencia',
  savings_in: 'Aporte ahorro',
  savings_out: 'Retiro ahorro',
}

const CADENCE_LABELS: Record<string, string> = {
  monthly: 'Mensual',
  weekly: 'Semanal',
  weekend: 'Fin de semana',
  occasional: 'Ocasional',
}

export function TransactionsPage({
  transactions,
  accounts,
  year,
  month,
  search,
  kindFilter,
  accountFilter,
  searchRef,
  onChangeMonth,
  onSearchChange,
  onKindFilterChange,
  onAccountFilterChange,
  onNewTransaction,
  onEditTransaction,
  onDeleted,
}: TransactionsPageProps) {
  const { currency, privacyMode } = useAuth()
  const { pushToast } = useToast()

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

  async function handleDelete(tx: Transaction) {
    if (!window.confirm('¿Eliminar este movimiento? Los saldos se recalcularán automáticamente.')) {
      return
    }
    try {
      await api.deleteTransaction(tx.id)
      pushToast({
        level: 'info',
        title: 'Movimiento eliminado',
        message: 'Tus saldos fueron actualizados.',
      })
      onDeleted()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'Error al eliminar',
        message: err instanceof ApiError ? err.message : 'Intenta nuevamente.',
      })
    }
  }

  function renderAmount(tx: Transaction) {
    if (tx.kind === 'income') {
      return (
        <span className="money inline-flex items-center gap-0.5 font-bold text-income">
          <ArrowUpRight className="h-4 w-4 shrink-0" />
          {formatMoney(tx.amount, currency, { signed: true, privacy: privacyMode })}
        </span>
      )
    }
    if (tx.kind === 'expense') {
      return (
        <span className="money inline-flex items-center gap-0.5 font-bold text-danger">
          <ArrowDownRight className="h-4 w-4 shrink-0" />
          {formatMoney(-Number(tx.amount), currency, { privacy: privacyMode })}
        </span>
      )
    }
    if (tx.kind === 'transfer') {
      return (
        <span className="money inline-flex items-center gap-1 font-bold text-brand">
          <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
          {formatMoney(tx.amount, currency, { privacy: privacyMode })}
        </span>
      )
    }
    return (
      <span className="money inline-flex items-center gap-1 font-bold text-vault">
        <PiggyBank className="h-3.5 w-3.5 shrink-0" />
        {tx.kind === 'savings_in' ? '+' : '−'}
        {formatMoney(tx.amount, currency, { privacy: privacyMode })}
      </span>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-primary sm:text-2xl">
            Movimientos
          </h1>
          <p className="text-xs text-muted sm:text-sm">
            Historial filtrable de ingresos, gastos, transferencias y ahorros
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
            onClick={onNewTransaction}
            className="btn-primary hidden md:inline-flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold"
          >
            <Plus className="h-4 w-4" />
            <span>Registrar</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            ref={searchRef}
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar descripción... (/)"
            className="h-11 w-full rounded-xl border border-subtle bg-card pl-10 pr-3 text-sm text-primary placeholder:text-muted focus:border-brand focus:outline-none"
          />
        </div>

        <select
          value={kindFilter}
          onChange={(e) => onKindFilterChange(e.target.value)}
          aria-label="Filtrar por tipo"
          className="h-11 w-full rounded-xl border border-subtle bg-card px-3 text-sm text-primary focus:border-brand focus:outline-none"
        >
          <option value="">Todos los tipos</option>
          <option value="expense">Gastos</option>
          <option value="income">Ingresos</option>
          <option value="transfer">Transferencias</option>
          <option value="savings_in">Aportes ahorro</option>
          <option value="savings_out">Retiros ahorro</option>
        </select>

        <select
          value={accountFilter}
          onChange={(e) => onAccountFilterChange(e.target.value)}
          aria-label="Filtrar por cuenta"
          className="h-11 w-full rounded-xl border border-subtle bg-card px-3 text-sm text-primary focus:border-brand focus:outline-none"
        >
          <option value="">Todas las cuentas</option>
          {accounts.map((acc) => (
            <option key={acc.id} value={acc.id}>
              {acc.name}
            </option>
          ))}
        </select>
      </div>

      {transactions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-subtle bg-card p-8 text-center">
          <p className="text-sm font-semibold text-primary">No hay movimientos que coincidan</p>
          <p className="mt-1 text-xs text-muted">
            Prueba cambiar los filtros o registra un nuevo movimiento.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Cards (<768px) — no horizontal scroll */}
          <div className="space-y-2.5 md:hidden">
            {transactions.map((tx) => (
              <div
                key={tx.id}
                className="rounded-2xl border border-subtle bg-card p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-elevated text-brand">
                      <LucideIcon name={tx.category_icon || 'tag'} className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-primary">
                        {tx.description || tx.category_name || tx.goal_name || KIND_LABELS[tx.kind]}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {formatShortDate(tx.date)} · {tx.account_name}
                        {tx.to_account_name ? ` → ${tx.to_account_name}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right text-sm">{renderAmount(tx)}</div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-subtle pt-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                    <span className="rounded-md bg-elevated px-2 py-0.5 font-medium">
                      {KIND_LABELS[tx.kind]}
                    </span>
                    {tx.income_cadence && (
                      <span className="rounded-md bg-income/15 px-2 py-0.5 font-semibold text-income">
                        {CADENCE_LABELS[tx.income_cadence]}
                      </span>
                    )}
                    {tx.goal_name && (
                      <span className="rounded-md bg-vault/15 px-2 py-0.5 font-semibold text-vault">
                        {tx.goal_name}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => onEditTransaction(tx)}
                      aria-label="Editar movimiento"
                      className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-primary"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(tx)}
                      aria-label="Eliminar movimiento"
                      className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-danger"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop/Tablet Table (md+) */}
          <div className="hidden md:block overflow-x-auto rounded-2xl border border-subtle bg-card">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-subtle text-xs text-muted">
                  <th className="py-3 pl-4 pr-3 font-semibold">Fecha</th>
                  <th className="py-3 px-3 font-semibold">Detalle</th>
                  <th className="py-3 px-3 font-semibold">Cuenta</th>
                  <th className="py-3 px-3 font-semibold">Tipo</th>
                  <th className="py-3 px-3 text-right font-semibold">Monto</th>
                  <th className="py-3 pl-3 pr-4 text-right font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {transactions.map((tx) => (
                  <tr key={tx.id} className="aurora-hover hover:bg-elevated/50">
                    <td className="whitespace-nowrap py-3 pl-4 pr-3 text-xs font-medium text-muted">
                      {formatShortDate(tx.date)}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-brand">
                          <LucideIcon name={tx.category_icon || 'tag'} className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-primary">
                            {tx.description || tx.category_name || tx.goal_name || KIND_LABELS[tx.kind]}
                          </p>
                          {(tx.category_name || tx.goal_name) && (
                            <p className="truncate text-xs text-muted">
                              {tx.category_name || tx.goal_name}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs text-muted">
                      {tx.account_name}
                      {tx.to_account_name ? ` → ${tx.to_account_name}` : ''}
                    </td>
                    <td className="py-3 px-3 text-xs">
                      <span className="rounded-md bg-elevated px-2 py-1 font-medium text-muted">
                        {KIND_LABELS[tx.kind]}
                      </span>
                      {tx.income_cadence && (
                        <span className="ml-1.5 rounded-md bg-income/15 px-2 py-1 font-semibold text-income">
                          {CADENCE_LABELS[tx.income_cadence]}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-3 px-3 text-right">{renderAmount(tx)}</td>
                    <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right">
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => onEditTransaction(tx)}
                          aria-label="Editar movimiento"
                          className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-primary"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(tx)}
                          aria-label="Eliminar movimiento"
                          className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-danger"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
