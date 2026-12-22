const ZERO_DECIMAL_CURRENCIES = new Set(['COP', 'CLP', 'ARS'])

export function formatMoney(
  value: string | number,
  currency = 'COP',
  options?: { signed?: boolean; privacy?: boolean },
): string {
  if (options?.privacy) return '••••••'
  const num = typeof value === 'string' ? Number(value) : value
  if (Number.isNaN(num)) return '$0'

  const abs = Math.abs(num)
  const digits = ZERO_DECIMAL_CURRENCIES.has(currency) ? 0 : 2
  const formatted = new Intl.NumberFormat('es-CO', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(abs)

  if (num < 0) return `−$${formatted}`
  if (options?.signed && num > 0) return `+$${formatted}`
  return `$${formatted}`
}

export function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  const dt = new Date(y, m - 1, d)
  return new Intl.DateTimeFormat('es-CO', {
    day: '2-digit',
    month: 'short',
  }).format(dt)
}

export function todayLocalIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export const MONTH_LABELS_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
]
