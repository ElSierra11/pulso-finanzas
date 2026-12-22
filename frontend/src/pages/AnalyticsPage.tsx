import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Flame,
  PieChart,
  Upload,
} from 'lucide-react'
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import { SwipeReview } from '../components/SwipeReview'
import {
  COLOR_BAR_CLASS,
  COLOR_SOFT_BG_CLASS,
  LucideIcon,
} from '../components/ui/LucideIcon'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type { AnalyticsLeaksData, Category, Transaction } from '../types'
import { formatMoney, MONTH_LABELS_ES, todayLocalIso } from '../utils/format'

interface AnalyticsPageProps {
  data: AnalyticsLeaksData | null
  reviewItems: Transaction[]
  categories: Category[]
  year: number
  month: number
  isOnline: boolean
  onChangeMonth: (year: number, month: number) => void
  onChanged: () => void
}

export function AnalyticsPage({
  data,
  reviewItems,
  categories,
  year,
  month,
  isOnline,
  onChangeMonth,
  onChanged,
}: AnalyticsPageProps) {
  const { currency, privacyMode, antExpenseThreshold, updatePreferences } = useAuth()
  const { pushAlerts, pushToast } = useToast()

  const [thresholdInput, setThresholdInput] = useState(antExpenseThreshold)
  const [savingThreshold, setSavingThreshold] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setThresholdInput(antExpenseThreshold)
  }, [antExpenseThreshold])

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

  async function handleSaveThreshold(e: FormEvent) {
    e.preventDefault()
    const clean = (thresholdInput || '30000').replace(/\s+/g, '').replace(',', '.')
    setSavingThreshold(true)
    try {
      await updatePreferences({ ant_expense_threshold: clean })
      pushToast({
        level: 'success',
        title: 'Umbral actualizado',
        message: `Gastos hormiga configurados hasta ${formatMoney(clean, currency)}.`,
      })
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'Valor inválido',
        message: err instanceof ApiError ? err.message : 'Ingresa un monto mayor a cero.',
      })
    } finally {
      setSavingThreshold(false)
    }
  }

  async function handleDownloadCsv(allTime: boolean) {
    setExporting(true)
    try {
      const blob = await api.downloadCsv(allTime ? undefined : year, allTime ? undefined : month)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = allTime
        ? `pulso_movimientos_${todayLocalIso()}.csv`
        : `pulso_movimientos_${year}_${String(month).padStart(2, '0')}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      pushToast({
        level: 'success',
        title: 'CSV exportado',
        message: 'Archivo listo para abrir en Excel o Google Sheets.',
      })
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'Error al exportar CSV',
        message: err instanceof ApiError ? err.message : 'Intenta nuevamente.',
      })
    } finally {
      setExporting(false)
    }
  }

  async function handleDownloadJson() {
    setExporting(true)
    try {
      const payload = await api.exportBackupJson()
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `pulso_respaldo_${todayLocalIso()}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      pushToast({
        level: 'success',
        title: 'Respaldo descargado',
        message: 'Guarda este archivo JSON en un lugar seguro.',
      })
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'Error al respaldar',
        message: err instanceof ApiError ? err.message : 'Intenta nuevamente.',
      })
    } finally {
      setExporting(false)
    }
  }

  async function handleRestoreFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    if (
      !window.confirm(
        'Restaurar un respaldo reemplazará tus cuentas, categorías, presupuestos, fijos, metas, movimientos y cierres actuales por los del archivo. ¿Continuar?',
      )
    ) {
      return
    }

    setRestoring(true)
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      const res = await api.restoreBackupJson(parsed)
      pushAlerts(res.alerts)
      onChanged()
    } catch (err) {
      pushToast({
        level: 'danger',
        title: 'No se pudo restaurar el respaldo',
        message:
          err instanceof ApiError
            ? err.message
            : 'El archivo no tiene un formato JSON válido de Pulso.',
      })
    } finally {
      setRestoring(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-primary sm:text-2xl">
            Analítica, fugas y respaldos
          </h1>
          <p className="text-xs text-muted sm:text-sm">
            Gastos hormiga, distribución por categoría, bandeja Swipe y exportación segura
          </p>
        </div>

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
      </div>

      {/* Swipe Review Inbox (shown prominently whenever items need review) */}
      <SwipeReview
        items={reviewItems}
        categories={categories}
        disabled={!isOnline}
        onUpdated={onChanged}
      />

      {/* Detector de Gastos Hormiga */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-subtle bg-card p-5 lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-primary">
                <Flame className="h-4 w-4 text-warning" />
                Detector de gastos hormiga
              </h2>
              <p className="text-xs text-muted">
                Compras pequeñas (≤ {formatMoney(data?.threshold || antExpenseThreshold, currency)}) en{' '}
                {MONTH_LABELS_ES[month - 1]}
              </p>
            </div>

            <form onSubmit={handleSaveThreshold} className="flex items-center gap-1.5">
              <input
                type="text"
                inputMode="decimal"
                disabled={!isOnline}
                value={thresholdInput}
                onChange={(e) => setThresholdInput(e.target.value)}
                aria-label="Umbral de gasto hormiga"
                className="money h-10 w-28 rounded-xl border border-subtle bg-elevated px-2.5 text-xs font-bold text-primary focus:border-brand focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={!isOnline || savingThreshold}
                className="btn-primary h-10 rounded-xl px-3 text-xs font-semibold disabled:opacity-50"
              >
                {savingThreshold ? '...' : 'Ajustar'}
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-elevated/60 p-3.5">
              <span className="text-[11px] font-medium text-muted">Total hormiga del mes</span>
              <p className="money mt-1 text-xl font-extrabold text-warning">
                {formatMoney(data?.ant_total || '0', currency, { privacy: privacyMode })}
              </p>
              <span className="text-[11px] text-muted">
                {data?.ant_count ?? 0} compra(s) · {data?.ant_share_pct ?? '0.0'}% del gasto
              </span>
            </div>

            <div className="rounded-xl border border-vault/30 bg-vault/10 p-3.5 sm:col-span-2">
              <span className="text-[11px] font-semibold text-vault">
                Ahorro anual estimado si bajan un 20%
              </span>
              <p className="money mt-1 text-2xl font-extrabold text-vault">
                +{formatMoney(data?.annual_savings_if_reduced_20pct || '0', currency, {
                  privacy: privacyMode,
                })}
              </p>
              <span className="text-[11px] text-muted">
                Dinero extra que podrías sumar a tu Caja de Ahorros al año
              </span>
            </div>
          </div>

          {data && data.top_leaks.length > 0 ? (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
                Principales fugas del mes
              </h3>
              <div className="divide-y divide-subtle rounded-xl border border-subtle bg-elevated/40 px-3">
                {data.top_leaks.map((leak, idx) => (
                  <div key={`${leak.label}-${idx}`} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warning/15 text-warning">
                        <LucideIcon name={leak.category_icon} className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-primary">{leak.label}</p>
                        <p className="text-xs text-muted">
                          {leak.count}x · {leak.category_name}
                        </p>
                      </div>
                    </div>
                    <div className="money shrink-0 text-right">
                      <p className="text-sm font-bold text-danger">
                        {formatMoney(-Number(leak.total), currency, { privacy: privacyMode })}
                      </p>
                      <p className="text-[11px] text-vault">
                        −20%: +{formatMoney(leak.annual_savings_20pct, currency, { privacy: privacyMode })}/año
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="rounded-xl bg-elevated/50 p-4 text-center text-xs text-muted">
              No se detectaron gastos hormiga en {MONTH_LABELS_ES[month - 1]} bajo este umbral.
            </p>
          )}
        </section>

        {/* Distribución por Categoría */}
        <section className="rounded-2xl border border-subtle bg-card p-5 lg:col-span-5 space-y-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-primary">
              <PieChart className="h-4 w-4 text-brand" />
              Gastos por categoría
            </h2>
            <p className="text-xs text-muted">
              Total del mes:{' '}
              <strong className="money text-primary">
                {formatMoney(data?.total_expenses || '0', currency, { privacy: privacyMode })}
              </strong>
            </p>
          </div>

          {!data || data.category_breakdown.length === 0 ? (
            <p className="rounded-xl bg-elevated/50 p-6 text-center text-xs text-muted">
              Sin gastos registrados en este mes.
            </p>
          ) : (
            <div className="space-y-3">
              {data.category_breakdown.map((cat) => {
                const soft = COLOR_SOFT_BG_CLASS[cat.color] || COLOR_SOFT_BG_CLASS.brand
                const bar = COLOR_BAR_CLASS[cat.color] || COLOR_BAR_CLASS.brand
                const pct = Math.min(100, Math.max(0, Number(cat.pct)))
                return (
                  <div key={`${cat.category_id}-${cat.name}`} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${soft}`}>
                          <LucideIcon name={cat.icon} className="h-3.5 w-3.5" />
                        </span>
                        <span className="truncate font-semibold text-primary">{cat.name}</span>
                        <span className="text-muted">({cat.count})</span>
                      </div>
                      <span className="money shrink-0 font-bold text-primary">
                        {formatMoney(cat.total, currency, { privacy: privacyMode })}{' '}
                        <span className="text-muted font-medium">({cat.pct}%)</span>
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-subtle/70">
                      <div
                        className={`h-full rounded-full ${bar} transition-all duration-300`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Exportación CSV y Respaldo / Restauración JSON */}
      <section className="rounded-2xl border border-subtle bg-card p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-primary">Exportación y respaldos</h2>
          <p className="text-xs text-muted">
            CSV protegido contra inyección de fórmulas y respaldo JSON completo aislado a tu cuenta
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            disabled={!isOnline || exporting}
            onClick={() => handleDownloadCsv(false)}
            className="aurora-hover flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-subtle bg-elevated px-4 text-xs font-semibold text-primary hover:border-brand hover:text-brand disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-income" />
            <span>CSV de {MONTH_LABELS_ES[month - 1]}</span>
          </button>

          <button
            type="button"
            disabled={!isOnline || exporting}
            onClick={() => handleDownloadCsv(true)}
            className="aurora-hover flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-subtle bg-elevated px-4 text-xs font-semibold text-primary hover:border-brand hover:text-brand disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-brand" />
            <span>CSV histórico completo</span>
          </button>

          <button
            type="button"
            disabled={!isOnline || exporting}
            onClick={handleDownloadJson}
            className="aurora-hover flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-subtle bg-elevated px-4 text-xs font-semibold text-primary hover:border-vault hover:text-vault disabled:opacity-50"
          >
            <Download className="h-4 w-4 text-vault" />
            <span>Descargar respaldo JSON</span>
          </button>

          <button
            type="button"
            disabled={!isOnline || restoring}
            onClick={() => fileInputRef.current?.click()}
            className="btn-primary flex min-h-[52px] items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            <span>{restoring ? 'Restaurando...' : 'Restaurar respaldo JSON'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleRestoreFile}
            className="hidden"
          />
        </div>
      </section>
    </div>
  )
}
