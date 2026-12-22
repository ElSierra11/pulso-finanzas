import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  CalendarCheck2,
  Download,
  Eye,
  EyeOff,
  Gauge,
  LayoutDashboard,
  LogOut,
  Moon,
  PiggyBank,
  Plus,
  Sun,
  Tags,
  Wallet,
  WifiOff,
} from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { useAuth } from '../context/AuthContext'
import { usePwaInstall } from '../utils/pwa'

export type NavTab =
  | 'dashboard'
  | 'transactions'
  | 'savings'
  | 'budgets'
  | 'recurring'
  | 'analytics'
  | 'accounts'
  | 'categories'

interface AppLayoutProps {
  activeTab: NavTab
  isOnline: boolean
  pendingReviewCount?: number
  onSelectTab: (tab: NavTab) => void
  onOpenNewTransaction: () => void
  onFocusSearch?: () => void
  children: ReactNode
}

const SIDEBAR_ITEMS: { id: NavTab; label: string; Icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Resumen', Icon: LayoutDashboard },
  { id: 'transactions', label: 'Movimientos', Icon: ArrowLeftRight },
  { id: 'savings', label: 'Ahorros', Icon: PiggyBank },
  { id: 'budgets', label: 'Presupuestos', Icon: Gauge },
  { id: 'recurring', label: 'Fijos', Icon: CalendarCheck2 },
  { id: 'analytics', label: 'Analítica', Icon: BarChart3 },
  { id: 'accounts', label: 'Cuentas', Icon: Wallet },
  { id: 'categories', label: 'Categorías', Icon: Tags },
]

// 5 compact items on mobile bottom bar (>=64px each at 320px width, zero scroll)
const MOBILE_BOTTOM_ITEMS: { id: NavTab; label: string; Icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Resumen', Icon: LayoutDashboard },
  { id: 'transactions', label: 'Movim.', Icon: ArrowLeftRight },
  { id: 'savings', label: 'Ahorros', Icon: PiggyBank },
  { id: 'budgets', label: 'Presup.', Icon: Gauge },
  { id: 'analytics', label: 'Analít.', Icon: BarChart3 },
]

export function AppLayout({
  activeTab,
  isOnline,
  pendingReviewCount = 0,
  onSelectTab,
  onOpenNewTransaction,
  onFocusSearch,
  children,
}: AppLayoutProps) {
  const { user, theme, privacyMode, toggleTheme, togglePrivacyMode, logout } = useAuth()
  const { canInstall, install } = usePwaInstall()

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      const key = e.key.toLowerCase()
      if (key === 'n') {
        if (!isOnline) return
        e.preventDefault()
        onOpenNewTransaction()
      } else if (key === 'p') {
        e.preventDefault()
        togglePrivacyMode()
      } else if (e.key === '/') {
        e.preventDefault()
        onSelectTab('transactions')
        onFocusSearch?.()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [isOnline, onOpenNewTransaction, togglePrivacyMode, onSelectTab, onFocusSearch])

  return (
    <div className="flex min-h-screen bg-app text-primary">
      {/* Tablet (md) compact icon sidebar + Laptop/Desktop (lg+) full sidebar */}
      <aside className="hidden md:flex md:w-20 lg:w-64 shrink-0 flex-col border-r border-subtle bg-card sticky top-0 h-screen">
        <div className="flex h-16 items-center justify-center lg:justify-start gap-3 border-b border-subtle px-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-brand">
            <Activity className="h-5 w-5" />
          </div>
          <div className="hidden lg:block min-w-0">
            <span className="block text-base font-extrabold tracking-tight text-primary">
              Pulso
            </span>
            <span className="block truncate text-xs text-muted">Finanzas personales</span>
          </div>
        </div>

        <div className="p-3">
          <button
            type="button"
            disabled={!isOnline}
            onClick={onOpenNewTransaction}
            title={isOnline ? 'Nuevo movimiento (N)' : 'Sin conexión: modo solo consulta'}
            className="btn-primary flex h-11 w-full items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold shadow-sm disabled:opacity-50"
          >
            <Plus className="h-5 w-5 shrink-0" />
            <span className="hidden lg:inline">Registrar</span>
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2" aria-label="Navegación principal">
          {SIDEBAR_ITEMS.map(({ id, label, Icon }) => {
            const active = activeTab === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                title={label}
                aria-current={active ? 'page' : undefined}
                className={`aurora-hover flex h-11 w-full items-center justify-center lg:justify-between gap-3 rounded-xl px-3 text-sm font-medium ${
                  active
                    ? 'bg-brand/15 text-brand font-semibold'
                    : 'text-muted hover:bg-elevated hover:text-primary'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className="hidden lg:inline truncate">{label}</span>
                </span>
                {id === 'analytics' && pendingReviewCount > 0 && (
                  <span className="hidden lg:inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-brand px-1.5 text-[10px] font-bold text-white">
                    {pendingReviewCount}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        <div className="space-y-1 border-t border-subtle p-3">
          {canInstall && (
            <button
              type="button"
              onClick={() => install()}
              title="Instalar app (PWA)"
              className="aurora-hover flex h-11 w-full items-center justify-center lg:justify-start gap-3 rounded-xl px-3 text-sm font-semibold text-vault hover:bg-vault/10"
            >
              <Download className="h-5 w-5 shrink-0" />
              <span className="hidden lg:inline truncate">Instalar app</span>
            </button>
          )}

          <button
            type="button"
            onClick={togglePrivacyMode}
            title="Modo privacidad (P)"
            className="aurora-hover flex h-11 w-full items-center justify-center lg:justify-start gap-3 rounded-xl px-3 text-sm text-muted hover:bg-elevated hover:text-primary"
          >
            {privacyMode ? (
              <EyeOff className="h-5 w-5 shrink-0 text-brand" />
            ) : (
              <Eye className="h-5 w-5 shrink-0" />
            )}
            <span className="hidden lg:inline truncate">
              {privacyMode ? 'Mostrar montos' : 'Ocultar montos'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            className="aurora-hover flex h-11 w-full items-center justify-center lg:justify-start gap-3 rounded-xl px-3 text-sm text-muted hover:bg-elevated hover:text-primary"
          >
            {theme === 'dark' ? (
              <Sun className="h-5 w-5 shrink-0" />
            ) : (
              <Moon className="h-5 w-5 shrink-0" />
            )}
            <span className="hidden lg:inline truncate">
              {theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}
            </span>
          </button>

          <div className="hidden lg:flex items-center justify-between gap-2 rounded-xl bg-elevated px-3 py-2.5 mt-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-primary">
                {user?.name || 'Mi cuenta'}
              </p>
              <p className="truncate text-[11px] text-muted">{user?.email}</p>
            </div>
            <button
              type="button"
              onClick={logout}
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
              className="aurora-hover flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-card hover:text-danger"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={logout}
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
            className="lg:hidden aurora-hover flex h-11 w-full items-center justify-center rounded-xl text-muted hover:bg-elevated hover:text-danger"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Offline Read-Only Banner (PWA v1) */}
        {!isOnline && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 border-b border-warning/40 bg-warning/15 px-3 py-2 text-xs font-semibold text-warning"
          >
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>Modo sin conexión (solo consulta). Conéctate para registrar o editar.</span>
          </div>
        )}

        {/* Mobile Top Bar (<768px) */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-subtle bg-card/95 px-2.5 backdrop-blur-md md:hidden">
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-brand">
              <Activity className="h-5 w-5" />
            </div>
            <span className="truncate text-sm font-extrabold tracking-tight text-primary">
              Pulso
            </span>
          </div>
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => onSelectTab('recurring')}
              aria-label="Gastos fijos"
              className={`aurora-hover flex h-11 w-10 items-center justify-center rounded-xl ${
                activeTab === 'recurring' ? 'text-brand' : 'text-muted'
              }`}
            >
              <CalendarCheck2 className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('accounts')}
              aria-label="Cuentas"
              className={`aurora-hover flex h-11 w-10 items-center justify-center rounded-xl ${
                activeTab === 'accounts' ? 'text-brand' : 'text-muted'
              }`}
            >
              <Wallet className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('categories')}
              aria-label="Categorías"
              className={`aurora-hover flex h-11 w-10 items-center justify-center rounded-xl ${
                activeTab === 'categories' ? 'text-brand' : 'text-muted'
              }`}
            >
              <Tags className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={togglePrivacyMode}
              aria-label={privacyMode ? 'Mostrar montos' : 'Ocultar montos'}
              className="aurora-hover flex h-11 w-10 items-center justify-center rounded-xl text-muted"
            >
              {privacyMode ? <EyeOff className="h-5 w-5 text-brand" /> : <Eye className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Cambiar tema"
              className="aurora-hover flex h-11 w-10 items-center justify-center rounded-xl text-muted"
            >
              {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={logout}
              aria-label="Cerrar sesión"
              className="aurora-hover flex h-11 w-10 items-center justify-center rounded-xl text-muted hover:text-danger"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </header>

        {/* Main Content Area — max-w-1440px on 2xl */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-4 pb-28 sm:px-5 md:px-6 md:py-6 md:pb-8">
          {children}
        </main>
      </div>

      {/* Mobile Floating Action Button (FAB) */}
      <button
        type="button"
        disabled={!isOnline}
        onClick={onOpenNewTransaction}
        aria-label="Registrar movimiento"
        className="btn-primary fixed bottom-20 right-4 z-30 flex h-14 w-14 items-center justify-center rounded-2xl shadow-lg md:hidden mb-safe disabled:opacity-40"
      >
        <Plus className="h-6 w-6" />
      </button>

      {/* Mobile Bottom Navigation Bar (<768px) */}
      <nav
        aria-label="Navegación móvil"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-subtle bg-card/95 backdrop-blur-md md:hidden"
      >
        {MOBILE_BOTTOM_ITEMS.map(({ id, label, Icon }) => {
          const active = activeTab === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={active ? 'page' : undefined}
              className={`aurora-hover relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] font-medium ${
                active ? 'text-brand font-semibold' : 'text-muted'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate max-w-full">{label}</span>
              {id === 'analytics' && pendingReviewCount > 0 && (
                <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-brand" />
              )}
            </button>
          )
        })}
      </nav>
    </div>
  )
}
