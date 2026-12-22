import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import { useToast } from '../context/ToastContext'
import type { SavingsGoal, SemanticColor } from '../types'
import { ICON_OPTIONS, LucideIcon } from './ui/LucideIcon'
import { Modal } from './ui/Modal'

interface GoalModalProps {
  open: boolean
  onClose: () => void
  editing?: SavingsGoal | null
  onSaved: () => void
}

const GOAL_COLORS: { id: SemanticColor; label: string }[] = [
  { id: 'vault', label: 'Ahorro' },
  { id: 'brand', label: 'Aurora' },
  { id: 'income', label: 'Verde' },
  { id: 'info', label: 'Azul' },
]

export function GoalModal({ open, onClose, editing, onSaved }: GoalModalProps) {
  const { pushToast } = useToast()
  const [name, setName] = useState('')
  const [targetAmount, setTargetAmount] = useState('')
  const [targetDate, setTargetDate] = useState('')
  const [icon, setIcon] = useState('target')
  const [color, setColor] = useState<SemanticColor>('vault')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editing) {
      setName(editing.name)
      setTargetAmount(editing.target_amount)
      setTargetDate(editing.target_date || '')
      setIcon(editing.icon || 'target')
      setColor(editing.color || 'vault')
    } else {
      setName('')
      setTargetAmount('')
      setTargetDate('')
      setIcon('shield')
      setColor('vault')
    }
  }, [open, editing])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const cleanAmount = targetAmount.replace(/\s+/g, '').replace(',', '.')
    if (!cleanAmount || Number(cleanAmount) <= 0) {
      pushToast({ level: 'danger', title: 'Meta inválida', message: 'Ingresa un objetivo mayor a cero.' })
      return
    }
    setSubmitting(true)
    try {
      const payload = {
        name: name.trim(),
        icon,
        color,
        target_amount: cleanAmount,
        target_date: targetDate || null,
      }
      if (editing) {
        await api.updateGoal(editing.id, payload)
      } else {
        await api.createGoal(payload)
      }
      pushToast({
        level: 'success',
        title: editing ? 'Meta actualizada' : 'Meta creada',
        message: `"${name.trim()}" lista para recibir aportes.`,
      })
      onSaved()
      onClose()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo guardar la meta',
        message: err instanceof ApiError ? err.message : 'Verifica los datos.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Editar meta de ahorro' : 'Nueva meta de ahorro'}
      subtitle="El avance se calcula automáticamente desde tus aportes"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="goal-name" className="mb-1.5 block text-xs font-semibold text-muted">
            Nombre de la meta
          </label>
          <input
            id="goal-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej. Fondo de emergencia"
            className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm text-primary placeholder:text-muted focus:border-brand focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="goal-target" className="mb-1.5 block text-xs font-semibold text-muted">
              Monto objetivo
            </label>
            <input
              id="goal-target"
              type="text"
              inputMode="decimal"
              required
              value={targetAmount}
              onChange={(e) => setTargetAmount(e.target.value)}
              placeholder="Ej. 2000000"
              className="money h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm font-bold text-primary placeholder:text-muted focus:border-brand focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="goal-date" className="mb-1.5 block text-xs font-semibold text-muted">
              Fecha límite (opcional)
            </label>
            <input
              id="goal-date"
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm text-primary focus:border-brand focus:outline-none"
            />
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-semibold text-muted">Color de barra</span>
          <div className="grid grid-cols-4 gap-2">
            {GOAL_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setColor(c.id)}
                className={`aurora-hover h-11 rounded-xl border text-xs font-semibold ${
                  color === c.id
                    ? 'border-brand bg-brand/15 text-brand'
                    : 'border-subtle bg-elevated text-muted hover:text-primary'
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
                className={`aurora-hover flex h-11 w-full items-center justify-center rounded-xl border ${
                  icon === key
                    ? 'border-brand bg-brand/15 text-brand'
                    : 'border-subtle bg-elevated text-muted hover:text-primary'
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
            {submitting ? 'Guardando...' : editing ? 'Actualizar' : 'Crear meta'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
