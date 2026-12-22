import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { api, ensureCsrfToken, refreshAccessToken } from '../api/client'
import type { ThemeMode, User, UserPreferences } from '../types'
import { clearOfflineUserCache } from '../utils/pwa'

interface AuthContextValue {
  user: User | null
  loading: boolean
  theme: ThemeMode
  privacyMode: boolean
  currency: string
  minAvailableThreshold: string
  defaultAutoSavePct: number
  antExpenseThreshold: string
  login: (email: string, password: string) => Promise<void>
  register: (name: string, email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  toggleTheme: () => Promise<void>
  togglePrivacyMode: () => Promise<void>
  updatePreferences: (prefs: Partial<UserPreferences>) => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)
const LOCAL_THEME_KEY = 'pulso_theme'

function applyThemeToDom(mode: ThemeMode) {
  const root = document.documentElement
  if (mode === 'light') {
    root.setAttribute('data-theme', 'light')
  } else {
    root.removeAttribute('data-theme')
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = window.localStorage.getItem(LOCAL_THEME_KEY)
    return saved === 'light' ? 'light' : 'dark'
  })
  const [privacyMode, setPrivacyMode] = useState(false)

  useEffect(() => {
    applyThemeToDom(theme)
    window.localStorage.setItem(LOCAL_THEME_KEY, theme)
  }, [theme])

  const syncUserPrefs = useCallback((u: User) => {
    if (u.preferences?.theme === 'light' || u.preferences?.theme === 'dark') {
      setTheme(u.preferences.theme)
    }
    setPrivacyMode(Boolean(u.preferences?.privacy_mode))
  }, [])

  useEffect(() => {
    let active = true
    async function bootstrap() {
      try {
        await ensureCsrfToken()
        const token = await refreshAccessToken()
        if (token && active) {
          const me = await api.getMe()
          if (active) {
            setUser(me)
            syncUserPrefs(me)
          }
        }
      } catch {
        if (active) setUser(null)
      } finally {
        if (active) setLoading(false)
      }
    }
    bootstrap()
    return () => {
      active = false
    }
  }, [syncUserPrefs])

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await api.login({ email, password })
      setUser(data.user)
      syncUserPrefs(data.user)
    },
    [syncUserPrefs],
  )

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const data = await api.register({ name, email, password })
      setUser(data.user)
      syncUserPrefs(data.user)
    },
    [syncUserPrefs],
  )

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } finally {
      await clearOfflineUserCache()
      setUser(null)
      setPrivacyMode(false)
    }
  }, [])

  const updatePreferences = useCallback(
    async (prefs: Partial<UserPreferences>) => {
      if (prefs.theme) setTheme(prefs.theme)
      if (typeof prefs.privacy_mode === 'boolean') setPrivacyMode(prefs.privacy_mode)
      if (!user) return
      const updated = await api.updateMe({ preferences: prefs })
      setUser(updated)
      syncUserPrefs(updated)
    },
    [user, syncUserPrefs],
  )

  const toggleTheme = useCallback(async () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark'
    try {
      await updatePreferences({ theme: next })
    } catch {
      // keep optimistic UI
    }
  }, [theme, updatePreferences])

  const togglePrivacyMode = useCallback(async () => {
    const next = !privacyMode
    try {
      await updatePreferences({ privacy_mode: next })
    } catch {
      // keep optimistic UI
    }
  }, [privacyMode, updatePreferences])

  const currency = user?.preferences?.currency || 'COP'
  const minAvailableThreshold = user?.preferences?.min_available_threshold || '0.00'
  const defaultAutoSavePct = user?.preferences?.default_auto_save_pct || 0
  const antExpenseThreshold = user?.preferences?.ant_expense_threshold || '30000.00'

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        theme,
        privacyMode,
        currency,
        minAvailableThreshold,
        defaultAutoSavePct,
        antExpenseThreshold,
        login,
        register,
        logout,
        toggleTheme,
        togglePrivacyMode,
        updatePreferences,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return ctx
}
