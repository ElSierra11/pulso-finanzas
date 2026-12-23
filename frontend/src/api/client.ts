import type {
  Account,
  AnalyticsLeaksData,
  BackendAlert,
  Category,
  CategoryBudgetItem,
  DashboardData,
  ParsedTransactionPreview,
  RecurringMonthResponse,
  RecurringRuleItem,
  SavingsGoal,
  SavingsOverviewData,
  Transaction,
  User,
  UserPreferences,
} from '../types'

// Base API origin: empty uses same-origin proxy (Vite in dev / Vercel rewrite in prod, ideal for Safari/iOS cookies).
// Set VITE_API_URL=https://your-service.onrender.com if calling Render directly cross-origin.
const API_ORIGIN = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
const API_BASE = `${API_ORIGIN}/api/v1`

// Access token kept strictly in memory (Plan v2 §1)
let accessToken: string | null = null
let csrfTokenCache: string | null = null
let refreshInFlight: Promise<string | null> | null = null

export function setAccessToken(token: string | null) {
  accessToken = token
}

export function getAccessToken(): string | null {
  return accessToken
}

function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(^|; )${name}=([^;]*)`))
  return match ? decodeURIComponent(match[2]) : null
}

export async function ensureCsrfToken(): Promise<string> {
  const fromCookie = getCookie('csrftoken')
  if (fromCookie) {
    csrfTokenCache = fromCookie
    return fromCookie
  }
  if (csrfTokenCache) return csrfTokenCache
  const res = await fetch(`${API_BASE}/auth/csrf/`, {
    method: 'GET',
    credentials: 'include',
  })
  if (res.ok) {
    const data = await res.json()
    csrfTokenCache = data.csrfToken || getCookie('csrftoken') || ''
    return csrfTokenCache || ''
  }
  return ''
}

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight
  refreshInFlight = (async () => {
    try {
      const csrf = await ensureCsrfToken()
      const res = await fetch(`${API_BASE}/auth/refresh/`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': csrf,
        },
      })
      if (!res.ok) {
        accessToken = null
        return null
      }
      const data = await res.json()
      accessToken = data.access || null
      return accessToken
    } catch {
      accessToken = null
      return null
    } finally {
      refreshInFlight = null
    }
  })()
  return refreshInFlight
}

export class ApiError extends Error {
  status: number
  data: Record<string, unknown>

  constructor(status: number, data: Record<string, unknown>, message: string) {
    super(message)
    this.status = status
    this.data = data
  }
}

function extractErrorMessage(data: unknown, fallback: string): string {
  if (!data || typeof data !== 'object') return fallback
  const obj = data as Record<string, unknown>
  if (typeof obj.detail === 'string') return obj.detail
  for (const val of Object.values(obj)) {
    if (Array.isArray(val) && typeof val[0] === 'string') return val[0]
    if (typeof val === 'string') return val
  }
  return fallback
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true,
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase()
  // Plan v2 §4.G: PWA v1 offline is strictly read-only
  if (typeof navigator !== 'undefined' && !navigator.onLine && method !== 'GET') {
    throw new ApiError(
      0,
      {},
      'Sin conexión: Pulso está en modo solo consulta. Conéctate a internet para guardar cambios.',
    )
  }

  const headers = new Headers(options.headers || {})
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json')
  }
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`)
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  })

  if (res.status === 401 && retryOn401) {
    const newAccess = await refreshAccessToken()
    if (newAccess) {
      return apiFetch<T>(path, options, false)
    }
  }

  if (res.status === 204) {
    return undefined as T
  }

  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        throw new ApiError(
          res.status,
          {},
          'El servidor en Render está despertando. Espera 20–30 segundos e intenta nuevamente.',
        )
      }
      throw new ApiError(
        res.status,
        {},
        `Respuesta inesperada del servidor (HTTP ${res.status}).`,
      )
    }
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      parsed,
      extractErrorMessage(parsed, 'Ocurrió un error al comunicarse con el servidor.'),
    )
  }

  return parsed as T
}

export const api = {
  // Auth
  async register(payload: { name: string; email: string; password: string }) {
    const csrf = await ensureCsrfToken()
    const data = await apiFetch<{ access: string; user: User }>(
      '/auth/register/',
      {
        method: 'POST',
        headers: { 'X-CSRFToken': csrf },
        body: JSON.stringify(payload),
      },
      false,
    )
    setAccessToken(data.access)
    return data
  },

  async login(payload: { email: string; password: string }) {
    const csrf = await ensureCsrfToken()
    const data = await apiFetch<{ access: string; user: User }>(
      '/auth/login/',
      {
        method: 'POST',
        headers: { 'X-CSRFToken': csrf },
        body: JSON.stringify(payload),
      },
      false,
    )
    setAccessToken(data.access)
    return data
  },

  async logout() {
    const csrf = await ensureCsrfToken()
    try {
      await apiFetch(
        '/auth/logout/',
        {
          method: 'POST',
          headers: { 'X-CSRFToken': csrf },
        },
        false,
      )
    } finally {
      setAccessToken(null)
    }
  },

  getMe() {
    return apiFetch<User>('/auth/me/')
  },

  updateMe(payload: { name?: string; preferences?: Partial<UserPreferences> }) {
    return apiFetch<User>('/auth/me/', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },

  // Dashboard
  getDashboard(year: number, month: number) {
    return apiFetch<DashboardData>(`/dashboard/?year=${year}&month=${month}`)
  },

  // Accounts
  listAccounts() {
    return apiFetch<Account[]>('/accounts/')
  },
  createAccount(payload: Partial<Account>) {
    return apiFetch<Account>('/accounts/', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateAccount(id: number, payload: Partial<Account>) {
    return apiFetch<Account>(`/accounts/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },
  deleteAccount(id: number) {
    return apiFetch<void>(`/accounts/${id}/`, { method: 'DELETE' })
  },

  // Categories
  listCategories() {
    return apiFetch<Category[]>('/categories/')
  },
  createCategory(payload: Partial<Category>) {
    return apiFetch<Category>('/categories/', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateCategory(id: number, payload: Partial<Category>) {
    return apiFetch<Category>(`/categories/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },
  deleteCategory(id: number) {
    return apiFetch<void>(`/categories/${id}/`, { method: 'DELETE' })
  },

  // Budgets (Phase 2)
  listBudgets(year: number, month: number) {
    return apiFetch<{ year: number; month: number; budgets: CategoryBudgetItem[] }>(
      `/budgets/?year=${year}&month=${month}`,
    )
  },
  createBudget(payload: { category: number; year: number; month: number; amount: string }) {
    return apiFetch<CategoryBudgetItem>('/budgets/', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateBudget(id: number, payload: { amount?: string }) {
    return apiFetch<CategoryBudgetItem>(`/budgets/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },
  deleteBudget(id: number) {
    return apiFetch<void>(`/budgets/${id}/`, { method: 'DELETE' })
  },

  // Recurring Rules (Phase 2)
  listRecurring(year: number, month: number) {
    return apiFetch<RecurringMonthResponse>(`/recurring/?year=${year}&month=${month}`)
  },
  createRecurring(payload: Record<string, unknown>) {
    return apiFetch<RecurringRuleItem>('/recurring/', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateRecurring(id: number, payload: Record<string, unknown>) {
    return apiFetch<RecurringRuleItem>(`/recurring/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },
  deleteRecurring(id: number) {
    return apiFetch<void>(`/recurring/${id}/`, { method: 'DELETE' })
  },
  logRecurring(id: number, payload: { year: number; month: number; period?: string }) {
    return apiFetch<{
      transaction: Transaction
      operation_id: string
      alerts: BackendAlert[]
    }>(`/recurring/${id}/log/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  // Goals & Savings Vault (Phase 3)
  getSavingsOverview(year: number, month: number) {
    return apiFetch<SavingsOverviewData>(`/savings/overview/?year=${year}&month=${month}`)
  },
  savingsTransfer(payload: {
    direction: 'in' | 'out'
    amount: string
    date: string
    account: number
    goal?: number | null
    description?: string
  }) {
    return apiFetch<{
      transaction: Transaction
      operation_id: string
      alerts: BackendAlert[]
    }>('/savings/transfer/', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  closeSavingsMonth(payload: {
    year: number
    month: number
    deposit_amount?: string
    account?: number
    goal?: number | null
  }) {
    return apiFetch<{ overview: SavingsOverviewData; alerts: BackendAlert[] }>(
      '/savings/close-month/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },
  reopenSavingsMonth(payload: {
    year: number
    month: number
    revert_closing_deposit?: boolean
  }) {
    return apiFetch<{ overview: SavingsOverviewData; alerts: BackendAlert[] }>(
      '/savings/reopen-month/',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  // Goals
  listGoals() {
    return apiFetch<SavingsGoal[]>('/goals/')
  },
  createGoal(payload: {
    name: string
    icon: string
    color: string
    target_amount: string
    target_date: string | null
  }) {
    return apiFetch<SavingsGoal>('/goals/', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateGoal(id: number, payload: Partial<SavingsGoal>) {
    return apiFetch<SavingsGoal>(`/goals/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },
  deleteGoal(id: number) {
    return apiFetch<void>(`/goals/${id}/`, { method: 'DELETE' })
  },

  // Transactions & Undo (Phase 2) + Natural Parse & Inbox (Phase 4)
  listTransactions(params?: {
    year?: number
    month?: number
    kind?: string
    account?: number
    category?: number
    q?: string
    needs_review?: boolean
  }) {
    const sp = new URLSearchParams()
    if (params?.year) sp.set('year', String(params.year))
    if (params?.month) sp.set('month', String(params.month))
    if (params?.kind) sp.set('kind', params.kind)
    if (params?.account) sp.set('account', String(params.account))
    if (params?.category) sp.set('category', String(params.category))
    if (params?.q) sp.set('q', params.q)
    if (typeof params?.needs_review === 'boolean') {
      sp.set('needs_review', params.needs_review ? 'true' : 'false')
    }
    const qs = sp.toString()
    return apiFetch<Transaction[]>(`/transactions/${qs ? `?${qs}` : ''}`)
  },
  parseTransaction(text: string) {
    return apiFetch<ParsedTransactionPreview>('/transactions/parse/', {
      method: 'POST',
      body: JSON.stringify({ text }),
    })
  },
  getAnalyticsLeaks(year: number, month: number) {
    return apiFetch<AnalyticsLeaksData>(`/analytics/leaks/?year=${year}&month=${month}`)
  },
  async downloadCsv(year?: number, month?: number): Promise<Blob> {
    const sp = new URLSearchParams()
    if (year) sp.set('year', String(year))
    if (month) sp.set('month', String(month))
    const qs = sp.toString()
    const headers = new Headers()
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
    const res = await fetch(`${API_BASE}/export/csv/${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      headers,
      credentials: 'include',
    })
    if (!res.ok) {
      throw new ApiError(res.status, {}, 'No se pudo generar el archivo CSV.')
    }
    return res.blob()
  },
  exportBackupJson() {
    return apiFetch<Record<string, unknown>>('/backup/json/')
  },
  restoreBackupJson(payload: Record<string, unknown>) {
    return apiFetch<{
      restored: Record<string, number>
      alerts: BackendAlert[]
    }>('/backup/json/', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  createTransaction(payload: Record<string, unknown>) {
    return apiFetch<{
      transaction: Transaction
      operation_id: string
      auto_saved_amount: string
      alerts: BackendAlert[]
    }>('/transactions/', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  updateTransaction(id: number, payload: Record<string, unknown>) {
    return apiFetch<{
      transaction: Transaction
      operation_id: string
      alerts: BackendAlert[]
    }>(`/transactions/${id}/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },
  deleteTransaction(id: number) {
    return apiFetch<void>(`/transactions/${id}/`, { method: 'DELETE' })
  },
  undoOperation(operationId: string) {
    return apiFetch<{ reverted_count: number; detail: string }>(`/operations/${operationId}/`, {
      method: 'DELETE',
    })
  },
}
