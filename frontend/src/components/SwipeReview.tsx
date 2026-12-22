import { Check, CheckCircle2, SkipForward } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, ApiError } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type { Category, Transaction } from '../types'
import { formatMoney, formatShortDate } from '../utils/format'
import { COLOR_SOFT_BG_CLASS, LucideIcon } from './ui/LucideIcon'

interface SwipeReviewProps {
  items: Transaction[]
  categories: Category[]
  disabled?: boolean
  onUpdated: () => void
}

export function SwipeReview({
  items,
  categories,
  disabled = false,
  onUpdated,
}: SwipeReviewProps) {
  const { currency, privacyMode } = useAuth()
  const { pushToast } = useToast()

  const [index, setIndex] = useState(0)
  const [selectedCatId, setSelectedCatId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [dragX, setDragX] = useState(0)
  const startXRef = useRef<number | null>(null)

  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-subtle bg-card p-6 text-center">
        <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-income" />
        <p className="text-sm font-bold text-primary">Bandeja al día</p>
        <p className="mt-1 text-xs text-muted">
          No tienes movimientos pendientes por clasificar.
        </p>
      </div>
    )
  }

  const safeIdx = index % items.length
  const current = items[safeIdx]
  const matchingCategories = categories.filter((c) =>
    current.kind === 'income' ? c.kind === 'income' : c.kind === 'expense',
  )
  const activeCatId = selectedCatId ?? current.category ?? matchingCategories[0]?.id ?? null

  async function handleConfirm(catIdOverride?: number | null) {
    if (disabled || saving) return
    const targetCat = catIdOverride !== undefined ? catIdOverride : activeCatId
    setSaving(true)
    try {
      await api.updateTransaction(current.id, {
        category: targetCat,
        needs_review: false,
      })
      pushToast({
        level: 'success',
        title: 'Movimiento clasificado',
        message: `"${current.description || 'Movimiento'}" actualizado.`,
      })
      setSelectedCatId(null)
      setDragX(0)
      onUpdated()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo clasificar',
        message: err instanceof ApiError ? err.message : 'Intenta nuevamente.',
      })
    } finally {
      setSaving(false)
    }
  }

  function handleSkip() {
    setSelectedCatId(null)
    setDragX(0)
    setIndex((prev) => (prev + 1) % items.length)
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (disabled) return
    startXRef.current = e.clientX
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (startXRef.current === null) return
    const delta = e.clientX - startXRef.current
    setDragX(Math.max(-110, Math.min(110, delta)))
  }

  function onPointerUp() {
    if (startXRef.current === null) return
    startXRef.current = null
    if (dragX > 70) {
      handleConfirm()
    } else if (dragX < -70) {
      handleSkip()
    } else {
      setDragX(0)
    }
  }

  return (
    <div className="rounded-2xl border border-brand/30 bg-card p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-primary">
            Clasificación rápida ({items.length} pendiente{items.length === 1 ? '' : 's'})
          </h2>
          <p className="text-xs text-muted">
            Desliza la tarjeta o usa los botones para asignar categoría al instante
          </p>
        </div>
        <span className="money rounded-lg bg-brand/15 px-2.5 py-1 text-xs font-bold text-brand">
          {safeIdx + 1} / {items.length}
        </span>
      </div>

      {/* Swipeable Card */}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{
          transform: `translateX(${dragX}px) rotate(${dragX * 0.03}deg)`,
          touchAction: 'pan-y',
        }}
        className="cursor-grab active:cursor-grabbing select-none rounded-2xl border border-subtle bg-elevated p-4 transition-transform duration-150"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-base font-extrabold text-primary">
              {current.description || 'Movimiento sin descripción'}
            </p>
            <p className="mt-0.5 text-xs text-muted">
              {formatShortDate(current.date)} · {current.account_name}
            </p>
          </div>
          <p
            className={`money shrink-0 text-lg font-extrabold ${
              current.kind === 'income' ? 'text-income' : 'text-danger'
            }`}
          >
            {current.kind === 'income'
              ? formatMoney(current.amount, currency, { signed: true, privacy: privacyMode })
              : formatMoney(-Number(current.amount), currency, { privacy: privacyMode })}
          </p>
        </div>
      </div>

      {/* Accessible 1-tap Category Chips (never relies only on swipe) */}
      <div className="flex flex-wrap gap-2">
        {matchingCategories.map((cat) => {
          const selected = activeCatId === cat.id
          const soft = COLOR_SOFT_BG_CLASS[cat.color] || COLOR_SOFT_BG_CLASS.brand
          return (
            <button
              key={cat.id}
              type="button"
              disabled={disabled || saving}
              onClick={() => setSelectedCatId(cat.id)}
              className={`aurora-hover flex min-h-[44px] items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                selected
                  ? 'border-brand bg-brand/15 text-brand'
                  : 'border-subtle bg-elevated text-primary hover:border-brand/50'
              }`}
            >
              <span className={`flex h-6 w-6 items-center justify-center rounded-md ${soft}`}>
                <LucideIcon name={cat.icon} className="h-3.5 w-3.5" />
              </span>
              <span>{cat.name}</span>
            </button>
          )
        })}
      </div>

      {/* Explicit Action Buttons */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={handleSkip}
          className="aurora-hover flex h-11 items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-4 text-xs font-semibold text-muted hover:text-primary"
        >
          <SkipForward className="h-4 w-4" />
          <span>Omitir</span>
        </button>

        <button
          type="button"
          disabled={disabled || saving}
          onClick={() => handleConfirm()}
          className="btn-primary flex h-11 items-center gap-1.5 rounded-xl px-5 text-xs font-semibold disabled:opacity-50"
        >
          <Check className="h-4 w-4" />
          <span>{saving ? 'Guardando...' : 'Confirmar categoría'}</span>
        </button>
      </div>
    </div>
  )
}
