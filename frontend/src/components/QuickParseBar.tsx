import { ArrowDownRight, ArrowUpRight, Check, Pencil, PiggyBank, Sparkles, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type { ParsedTransactionPreview } from '../types'
import { formatMoney, formatShortDate } from '../utils/format'

interface QuickParseBarProps {
  disabled?: boolean
  onSaved: () => void
  onAdjustPreview: (preview: ParsedTransactionPreview) => void
}

export function QuickParseBar({ disabled = false, onSaved, onAdjustPreview }: QuickParseBarProps) {
  const { currency } = useAuth()
  const { pushAlerts, pushToast } = useToast()

  const [text, setText] = useState('')
  const [parsing, setParsing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [preview, setPreview] = useState<ParsedTransactionPreview | null>(null)

  async function handleParse(e: FormEvent) {
    e.preventDefault()
    if (!text.trim() || disabled) return
    setParsing(true)
    try {
      const res = await api.parseTransaction(text.trim())
      setPreview(res)
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No pudimos interpretar el texto',
        message: err instanceof ApiError ? err.message : 'Prueba algo como "almuerzo 22k nequi".',
      })
    } finally {
      setParsing(false)
    }
  }

  async function handleConfirm() {
    if (!preview || disabled) return
    if (!preview.amount || !preview.account) {
      onAdjustPreview(preview)
      setPreview(null)
      return
    }
    setConfirming(true)
    try {
      const payload: Record<string, unknown> = {
        kind: preview.kind,
        amount: preview.amount,
        date: preview.date,
        account: preview.account,
        description: preview.description,
        needs_review: preview.needs_review,
      }
      if (preview.kind === 'expense' || preview.kind === 'income') {
        payload.category = preview.category
      }
      if (preview.kind === 'income' && preview.income_cadence) {
        payload.income_cadence = preview.income_cadence
      }
      const res = await api.createTransaction(payload)
      pushAlerts(res.alerts, onSaved)
      setPreview(null)
      setText('')
      onSaved()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo guardar',
        message: err instanceof ApiError ? err.message : 'Verifica la vista previa.',
      })
    } finally {
      setConfirming(false)
    }
  }

  return (
    <div className="rounded-2xl border border-subtle bg-card p-3.5 sm:p-4 space-y-3">
      <form onSubmit={handleParse} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1 min-w-0">
          <Sparkles className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-brand" />
          <input
            type="text"
            disabled={disabled}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              disabled
                ? 'Sin conexión: registro rápido pausado'
                : 'Registro rápido: ej. "almuerzo 22k nequi" o "pago finde 350k efectivo"'
            }
            aria-label="Registro rápido con texto natural"
            className="h-11 w-full rounded-xl border border-subtle bg-elevated pl-10 pr-3 text-sm text-primary placeholder:text-muted focus:border-brand focus:outline-none disabled:opacity-60"
          />
        </div>
        <button
          type="submit"
          disabled={disabled || parsing || !text.trim()}
          className="btn-primary h-11 shrink-0 rounded-xl px-4 text-xs font-semibold sm:text-sm disabled:opacity-50"
        >
          {parsing ? 'Analizando...' : 'Vista previa'}
        </button>
      </form>

      {/* Preview Confirmation Card (Plan v2 §4.B: never saves without confirming!) */}
      {preview && (
        <div className="animate-modal rounded-xl border border-brand/40 bg-elevated/80 p-3.5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  preview.kind === 'income'
                    ? 'bg-income/15 text-income'
                    : preview.kind === 'savings_in'
                      ? 'bg-vault/15 text-vault'
                      : 'bg-danger/15 text-danger'
                }`}
              >
                {preview.kind === 'income' ? (
                  <ArrowUpRight className="h-4 w-4" />
                ) : preview.kind === 'savings_in' ? (
                  <PiggyBank className="h-4 w-4" />
                ) : (
                  <ArrowDownRight className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-primary">
                  {preview.description || 'Movimiento detectado'}
                </p>
                <p className="text-xs text-muted">
                  {formatShortDate(preview.date)} · {preview.account_name || 'Sin cuenta'} ·{' '}
                  {preview.category_name || 'Sin categoría (irá a revisar)'}
                </p>
              </div>
            </div>

            <div className="money shrink-0 text-right">
              {preview.amount ? (
                <span
                  className={`text-base font-extrabold ${
                    preview.kind === 'income'
                      ? 'text-income'
                      : preview.kind === 'savings_in'
                        ? 'text-vault'
                        : 'text-danger'
                  }`}
                >
                  {preview.kind === 'income'
                    ? formatMoney(preview.amount, currency, { signed: true })
                    : preview.kind === 'savings_in'
                      ? `+${formatMoney(preview.amount, currency)}`
                      : formatMoney(-Number(preview.amount), currency)}
                </span>
              ) : (
                <span className="text-xs font-bold text-warning">Falta monto</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="aurora-hover flex h-11 items-center gap-1 rounded-xl border border-subtle bg-card px-3 text-xs font-semibold text-muted hover:text-primary"
            >
              <X className="h-4 w-4" />
              <span>Cancelar</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const p = preview
                setPreview(null)
                onAdjustPreview(p)
              }}
              className="aurora-hover flex h-11 items-center gap-1.5 rounded-xl border border-subtle bg-card px-3 text-xs font-semibold text-primary hover:border-brand hover:text-brand"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>Ajustar</span>
            </button>
            <button
              type="button"
              disabled={confirming}
              onClick={handleConfirm}
              className="btn-primary flex h-11 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
            >
              <Check className="h-4 w-4" />
              <span>{confirming ? 'Guardando...' : 'Confirmar y guardar'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
