import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { api, ApiError } from '../api/client'
import type { BackendAlert, ToastLevel } from '../types'

export interface ToastItem {
  id: string
  level: ToastLevel
  title: string
  message: string
  durationMs: number
  operationId?: string | null
  onUndoSuccess?: () => void
}

interface ToastContextValue {
  toasts: ToastItem[]
  pushToast: (
    toast: Omit<ToastItem, 'id' | 'durationMs'> & { durationMs?: number },
  ) => void
  pushAlerts: (alerts?: BackendAlert[], onUndoSuccess?: () => void) => void
  dismissToast: (id: string) => void
  undoToastOperation: (toast: ToastItem) => Promise<void>
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const pushToast = useCallback(
    ({
      level,
      title,
      message,
      durationMs,
      operationId,
      onUndoSuccess,
    }: Omit<ToastItem, 'id' | 'durationMs'> & { durationMs?: number }) => {
      const duration =
        durationMs ?? (operationId ? 7000 : level === 'danger' ? 6500 : 4500)
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      setToasts((prev) => [
        ...prev.slice(-3),
        { id, level, title, message, durationMs: duration, operationId, onUndoSuccess },
      ])
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id))
      }, duration)
    },
    [],
  )

  const pushAlerts = useCallback(
    (alerts?: BackendAlert[], onUndoSuccess?: () => void) => {
      if (!alerts || alerts.length === 0) return
      for (const alert of alerts) {
        pushToast({
          level: alert.level,
          title: alert.title,
          message: alert.message,
          operationId: alert.operation_id || null,
          onUndoSuccess: alert.operation_id ? onUndoSuccess : undefined,
        })
      }
    },
    [pushToast],
  )

  const undoToastOperation = useCallback(
    async (toast: ToastItem) => {
      if (!toast.operationId) return
      dismissToast(toast.id)
      try {
        const res = await api.undoOperation(toast.operationId)
        toast.onUndoSuccess?.()
        pushToast({
          level: 'info',
          title: 'Operación revertida',
          message:
            res.reverted_count > 1
              ? `Se revirtieron ${res.reverted_count} movimientos juntos.`
              : 'El movimiento fue revertido y tus saldos restaurados.',
        })
      } catch (err) {
        pushToast({
          level: 'danger',
          title: 'No se pudo deshacer',
          message: err instanceof ApiError ? err.message : 'La operación ya no existe.',
        })
      }
    },
    [dismissToast, pushToast],
  )

  return (
    <ToastContext.Provider
      value={{ toasts, pushToast, pushAlerts, dismissToast, undoToastOperation }}
    >
      {children}
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast debe usarse dentro de ToastProvider')
  return ctx
}
