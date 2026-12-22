import { Activity, Lock, Mail, Moon, Sun, User as UserIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'

export function AuthPage() {
  const { login, register, theme, toggleTheme } = useAuth()
  const { pushToast } = useToast()

  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      if (mode === 'login') {
        await login(email.trim(), password)
        pushToast({
          level: 'success',
          title: 'Bienvenido de nuevo',
          message: 'Sesión iniciada correctamente.',
        })
      } else {
        await register(name.trim(), email.trim(), password)
        pushToast({
          level: 'success',
          title: 'Cuenta creada',
          message: 'Preparamos tus cuentas y categorías base para comenzar.',
        })
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'No pudimos completar la solicitud. Intenta nuevamente.'
      setError(msg)
      pushToast({ level: 'danger', title: 'Error de acceso', message: msg })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-app px-4 py-8 text-primary">
      <div className="fixed right-4 top-4">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Cambiar tema"
          className="aurora-hover flex h-11 w-11 items-center justify-center rounded-xl border border-subtle bg-card text-muted hover:bg-elevated hover:text-primary"
        >
          {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>
      </div>

      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand/15 text-brand">
            <Activity className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-primary">Pulso</h1>
          <p className="mt-1 text-sm text-muted">
            Tus finanzas personales claras, privadas y siempre al día
          </p>
        </div>

        <div className="rounded-2xl border border-subtle bg-card p-6 shadow-xl">
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-elevated p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login')
                setError(null)
              }}
              className={`aurora-hover h-11 rounded-lg text-sm font-semibold ${
                mode === 'login' ? 'bg-card text-brand shadow-xs' : 'text-muted hover:text-primary'
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register')
                setError(null)
              }}
              className={`aurora-hover h-11 rounded-lg text-sm font-semibold ${
                mode === 'register'
                  ? 'bg-card text-brand shadow-xs'
                  : 'text-muted hover:text-primary'
              }`}
            >
              Crear cuenta
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="mb-1.5 block text-xs font-semibold text-muted">
                  Tu nombre
                </label>
                <div className="relative">
                  <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ej. Alejandro"
                    autoComplete="name"
                    className="h-11 w-full rounded-xl border border-subtle bg-elevated pl-10 pr-3 text-sm text-primary placeholder:text-muted focus:border-brand focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="mb-1.5 block text-xs font-semibold text-muted">
                Correo electrónico
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@correo.com"
                  autoComplete="email"
                  className="h-11 w-full rounded-xl border border-subtle bg-elevated pl-10 pr-3 text-sm text-primary placeholder:text-muted focus:border-brand focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="auth-password" className="mb-1.5 block text-xs font-semibold text-muted">
                Contraseña
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'Mínimo 8 caracteres' : 'Tu contraseña'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className="h-11 w-full rounded-xl border border-subtle bg-elevated pl-10 pr-3 text-sm text-primary placeholder:text-muted focus:border-brand focus:outline-none"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs font-medium text-danger"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary flex h-12 w-full items-center justify-center rounded-xl text-sm font-semibold disabled:opacity-60"
            >
              {submitting
                ? 'Procesando...'
                : mode === 'login'
                  ? 'Entrar a Pulso'
                  : 'Crear cuenta gratis'}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
