# Guía de Despliegue — Pulso (Render + Vercel)

Esta guía te permite desplegar **Pulso** en producción en menos de 10 minutos con **PostgreSQL 16 + Django (Gunicorn)** en **Render** y **React + Vite (PWA)** en **Vercel**, manteniendo cookies `httpOnly` + CSRF 100% compatibles con **iOS Safari, Android Chrome y escritorio**.

---

## Paso 1: Subir el repositorio a GitHub

Asegúrate de inicializar Git (si aún no lo has hecho) y subir el proyecto completo (`backend/`, `frontend/`, `render.yaml`, `docker-compose.yml`):

```powershell
git init
git add .
git commit -m "Pulso: Fases 1-4 completas listas para Vercel y Render"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/pulso-finanzas.git
git push -u origin main
```

*(`.gitignore` ya excluye `.venv/`, `node_modules/`, `.env` y `db.sqlite3`).*

---

## Paso 2: Desplegar Backend + PostgreSQL 16 en Render

### Opción rápida (Blueprint automático con `render.yaml`)
1. Entra a [dashboard.render.com](https://dashboard.render.com) → **New +** → **Blueprint**.
2. Conecta tu repositorio de GitHub (`pulso-finanzas`).
3. Render detectará automáticamente [render.yaml](file:///c:/Users/alejo/OneDrive/Documentos/Apps%20Desarrolladas/Presupuestos_A/render.yaml) y creará:
   - Base de datos **PostgreSQL 16** (`pulso-db`).
   - Web Service **Python / Django** (`pulso-api`) con `./build.sh` (`collectstatic` + `migrate`), `gunicorn` y healthcheck `/api/v1/health/`.
4. Cuando termine el despliegue, copia la URL pública de tu API, por ejemplo:
   `https://pulso-api.onrender.com`
5. Verifica que `https://pulso-api.onrender.com/api/v1/health/` responda:
   ```json
   {"status": "ok", "service": "pulso-api"}
   ```

> **Nota sobre permisos de `build.sh` en Windows:** si al subir desde Windows Git no marca `backend/build.sh` como ejecutable, ejecuta una vez:
> ```powershell
> git update-index --chmod=+x backend/build.sh
> git commit -m "Marcar build.sh ejecutable para Render"
> git push
> ```
> O bien pon en Render Build Command: `bash build.sh`.

---

## Paso 3: Conectar `vercel.json` y desplegar Frontend en Vercel

Usamos el **proxy rewrite de Vercel** (`/api/:path*` → Render) para que todas las llamadas de tu app salgan desde el **mismo dominio de Vercel**. Esto evita los bloqueos de cookies de terceros en iPhone/Safari y permite que el Service Worker de la PWA guarde consultas offline sin fricción.

1. Abre `frontend/vercel.json` y reemplaza `https://pulso-api.onrender.com` por tu URL real de Render (si cambió):
   ```json
   {
     "source": "/api/:path*",
     "destination": "https://TU-BACKEND-REAL.onrender.com/api/:path*"
   }
   ```
   Haz `git commit` y `git push`.
2. Entra a [vercel.com](https://vercel.com) → **Add New Project** → importa tu repo de GitHub.
3. Configura:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - **Environment Variables:** deja `VITE_API_URL` vacío (usa el proxy rewrite de `vercel.json`).
4. Pulsa **Deploy** y copia tu URL final de Vercel, ej.: `https://pulso-finanzas.vercel.app`.

---

## Paso 4: Cerrar CORS y CSRF en Render con tu URL real de Vercel

1. En **Render** → tu servicio `pulso-api` → **Environment**:
   - `CORS_ALLOWED_ORIGINS` = `https://pulso-finanzas.vercel.app`
   - `CSRF_TRUSTED_ORIGINS` = `https://pulso-finanzas.vercel.app`
   - `DJANGO_ALLOWED_HOSTS` = `pulso-api.onrender.com,pulso-finanzas.vercel.app`
   - `JWT_COOKIE_SECURE` = `True`
   - `JWT_COOKIE_SAMESITE` = `Lax`
2. Guarda cambios (Render reinicia automáticamente en segundos).

---

## Paso 5: Verificación final en producción
1. Abre `https://pulso-finanzas.vercel.app` desde tu PC y tu celular.
2. Crea tu cuenta real y comprueba:
   - Inicio de sesión y recarga de página (la cookie `httpOnly` mantiene tu sesión activa).
   - Instalación como **PWA** en el celular (*"Agregar a pantalla de inicio"* / *"Instalar app"*).
   - Al cerrar sesión, la caché offline de datos se limpia automáticamente.

> **Nota sobre el plan gratuito de Render:** si el backend pasa 15 minutos sin tráfico, Render lo "duerme" y la primera petición tarda ~25 segundos en despertarlo; luego funciona al instante.
