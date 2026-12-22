import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import { COLOR_SOFT_BG_CLASS, ICON_OPTIONS, LucideIcon } from '../components/ui/LucideIcon'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../context/ToastContext'
import type { Category, CategoryKind, SemanticColor } from '../types'

interface CategoriesPageProps {
  categories: Category[]
  onChanged: () => void
}

const COLOR_OPTIONS: { id: SemanticColor; label: string }[] = [
  { id: 'brand', label: 'Aurora' },
  { id: 'income', label: 'Verde' },
  { id: 'vault', label: 'Cian' },
  { id: 'danger', label: 'Coral' },
  { id: 'warning', label: 'Ámbar' },
  { id: 'info', label: 'Azul' },
]

export function CategoriesPage({ categories, onChanged }: CategoriesPageProps) {
  const { pushToast } = useToast()
  const [tab, setTab] = useState<CategoryKind>('expense')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Category | null>(null)

  const [name, setName] = useState('')
  const [kind, setKind] = useState<CategoryKind>('expense')
  const [thresholdPct, setThresholdPct] = useState('75')
  const [icon, setIcon] = useState('utensils')
  const [color, setColor] = useState<SemanticColor>('brand')
  const [submitting, setSubmitting] = useState(false)

  const filtered = categories.filter((c) => c.kind === tab)

  function openCreate() {
    setEditing(null)
    setName('')
    setKind(tab)
    setThresholdPct('75')
    setIcon(tab === 'income' ? 'briefcase' : 'utensils')
    setColor(tab === 'income' ? 'income' : 'brand')
    setModalOpen(true)
  }

  function openEdit(cat: Category) {
    setEditing(cat)
    setName(cat.name)
    setKind(cat.kind)
    setThresholdPct(String(cat.alert_threshold_pct ?? 75))
    setIcon(cat.icon)
    setColor(cat.color)
    setModalOpen(true)
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    try {
      const pct = Math.max(1, Math.min(100, Number(thresholdPct) || 75))
      const payload = {
        name: name.trim(),
        kind,
        alert_threshold_pct: pct,
        icon,
        color,
      }
      if (editing) {
        await api.updateCategory(editing.id, payload)
        pushToast({ level: 'success', title: 'Categoría actualizada', message: `"${name.trim()}" guardada.` })
      } else {
        await api.createCategory(payload)
        pushToast({ level: 'success', title: 'Categoría creada', message: `"${name.trim()}" agregada.` })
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

  async function handleDelete(cat: Category) {
    if (!window.confirm(`¿Eliminar la categoría "${cat.name}"?`)) return
    try {
      await api.deleteCategory(cat.id)
      pushToast({ level: 'info', title: 'Categoría eliminada', message: `"${cat.name}" eliminada.` })
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'Error al eliminar',
        message: err instanceof ApiError ? err.message : 'Intenta nuevamente.',
      })
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-primary sm:text-2xl">
            Categorías
          </h1>
          <p className="text-xs text-muted sm:text-sm">
            Organiza tus gastos e ingresos y personaliza el umbral de alerta preventiva
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="btn-primary flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold"
        >
          <Plus className="h-4 w-4" />
          <span>Nueva categoría</span>
        </button>
      </div>

      <div className="inline-grid grid-cols-2 gap-1 rounded-xl border border-subtle bg-card p-1">
        <button
          type="button"
          onClick={() => setTab('expense')}
          className={`aurora-hover h-11 rounded-lg px-5 text-sm font-semibold ${
            tab === 'expense' ? 'bg-brand/15 text-brand' : 'text-muted hover:text-primary'
          }`}
        >
          Gastos
        </button>
        <button
          type="button"
          onClick={() => setTab('income')}
          className={`aurora-hover h-11 rounded-lg px-5 text-sm font-semibold ${
            tab === 'income' ? 'bg-brand/15 text-brand' : 'text-muted hover:text-primary'
          }`}
        >
          Ingresos
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((cat) => {
          const badge = COLOR_SOFT_BG_CLASS[cat.color] || COLOR_SOFT_BG_CLASS.brand
          return (
            <div
              key={cat.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-subtle bg-card p-4"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${badge}`}>
                  <LucideIcon name={cat.icon} className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-bold text-primary">{cat.name}</h3>
                  <p className="text-xs text-muted">
                    {cat.kind === 'income'
                      ? 'Ingreso'
                      : `Gasto · alerta al ${cat.alert_threshold_pct}%`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openEdit(cat)}
                  aria-label={`Editar ${cat.name}`}
                  className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-primary"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(cat)}
                  aria-label={`Eliminar ${cat.name}`}
                  className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-danger"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          )
        })}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar categoría' : 'Nueva categoría'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="cat-name" className="mb-1.5 block text-xs font-semibold text-muted">
              Nombre
            </label>
            <input
              id="cat-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Gimnasio"
              className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm text-primary focus:border-brand focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-muted">Tipo</span>
              <div className="grid grid-cols-2 gap-2">
                {(['expense', 'income'] as CategoryKind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKind(k)}
                    className={`aurora-hover h-11 rounded-xl border text-xs font-semibold ${
                      kind === k
                        ? 'border-brand bg-brand/15 text-brand'
                        : 'border-subtle bg-elevated text-muted'
                    }`}
                  >
                    {k === 'expense' ? 'Gasto' : 'Ingreso'}
                  </button>
                ))}
              </div>
            </div>

            {kind === 'expense' && (
              <div>
                <label htmlFor="cat-thresh" className="mb-1.5 block text-xs font-semibold text-muted">
                  Umbral alerta preventiva (%)
                </label>
                <input
                  id="cat-thresh"
                  type="number"
                  min={1}
                  max={100}
                  value={thresholdPct}
                  onChange={(e) => setThresholdPct(e.target.value)}
                  className="money h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 text-sm font-bold text-primary focus:border-brand focus:outline-none"
                />
              </div>
            )}
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-semibold text-muted">Color</span>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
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
              {ICON_OPTIONS.map((key) => (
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
              {submitting ? 'Guardando...' : editing ? 'Actualizar' : 'Crear categoría'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
