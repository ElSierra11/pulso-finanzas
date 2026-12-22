import { AlertTriangle, CheckCircle2, Info, OctagonAlert, RotateCcw, X } from 'lucide-react'
import { useToast } from '../../context/ToastContext'
import type { ToastLevel } from '../../types'

const LEVEL_STYLES: Record<
  ToastLevel,
  { border: string; iconBg: string; bar: string; Icon: typeof CheckCircle2 }
> = {
  success: {
    border: 'border-income/50',
    iconBg: 'bg-income/15 text-income',
    bar: 'bg-income',
    Icon: CheckCircle2,
  },
  danger: {
    border: 'border-danger/60',
    iconBg: 'bg-danger/15 text-danger',
    bar: 'bg-danger',
    Icon: OctagonAlert,
  },
  warning: {
    border: 'border-warning/60',
    iconBg: 'bg-warning/15 text-warning',
    bar: 'bg-warning',
    Icon: AlertTriangle,
  },
  info: {
    border: 'border-info/50',
    iconBg: 'bg-info/15 text-info',
    bar: 'bg-info',
    Icon: Info,
  },
}

export function ToastContainer() {
  const { toasts, dismissToast, undoToastOperation } = useToast()

  if (toasts.length === 0) return null

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed top-3 inset-x-3 sm:inset-x-auto sm:right-4 sm:top-4 z-50 flex flex-col gap-2.5 sm:w-96"
    >
      {toasts.map((toast) => {
        const style = LEVEL_STYLES[toast.level]
        const Icon = style.Icon
        return (
          <div
            key={toast.id}
            role={toast.level === 'danger' ? 'alert' : 'status'}
            className={`pointer-events-auto toast-surface animate-toast relative overflow-hidden rounded-xl border ${style.border} shadow-lg`}
          >
            <div className="flex items-start gap-3 p-3.5">
              <div
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${style.iconBg}`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-primary leading-snug">{toast.title}</p>
                <p className="mt-0.5 text-xs text-muted leading-relaxed break-words">
                  {toast.message}
                </p>
                {toast.operationId && (
                  <button
                    type="button"
                    onClick={() => undoToastOperation(toast)}
                    className="aurora-hover mt-2 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-subtle bg-brand/15 px-3 py-1 text-xs font-bold text-brand hover:bg-brand/25"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Deshacer</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Cerrar alerta"
                className="aurora-hover flex h-11 w-11 -mr-2 -mt-2 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-subtle/40 hover:text-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="h-1 w-full bg-subtle/40">
              <div
                className={`animate-toast-bar h-full w-full ${style.bar}`}
                style={{ animationDuration: `${toast.durationMs}ms` }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}
