# Pulso — Finanzas Personales (Fases 1, 2, 3 y 4 Completas)

Aplicación web/PWA responsive construida con **Python 3.14 + Django 5.2 LTS + DRF + PostgreSQL 16** en el backend y **React 19 + TypeScript + Vite + Tailwind CSS v4** con la paleta **Aurora** en el frontend.

## Funcionalidades completas
- **Fase 1 (Base, seguridad y diseño Aurora)**:
  - Registro, login, `access` JWT en memoria y `refresh` en cookie `httpOnly` (`SameSite`, rotación y lista negra), protección CSRF en `/refresh/` y `/logout/`, límite de intentos y aislamiento estricto por usuario.
  - CRUD de cuentas (`cash`, `bank`, `wallet`, `card` con deuda inicial positiva), categorías con iconos Lucide (cero emojis), movimientos, Dashboard con Disponible Real, desglose S1–S5 y layout responsive desde 320 px con paleta **Aurora** (oscuro por defecto + claro persistido por usuario) y modo privacidad (`P`).
- **Fase 2 (Presupuestos, alertas, fijos y Deshacer)**:
  - Presupuestos mensuales por categoría (`CategoryBudget`) con copia automática al mes nuevo, barras semáforo Aurora (violeta normal, ámbar ≥ 75% configurable, rojo ≥ 100%) y mínimo configurable de Disponible Real.
  - Gastos fijos e ingresos recurrentes (`RecurringRule`) con estado *Pagado / Pendiente*, registro en 1 clic y descuento automático de fijos pendientes en el **Disponible Real**.
  - Ahorro automático opcional (`%`) al registrar ingresos dentro de `transaction.atomic()` y botón **Deshacer** en los Toasts (`DELETE /api/v1/operations/{operation_id}/`).
- **Fase 3 (Caja de Ahorros acumulativa, cierre mensual y metas)**:
  - `MonthlySavingsSnapshot` con cierre mensual asistido (`POST /api/v1/savings/close-month/`), bloqueo de meses cerrados, reapertura (`POST /api/v1/savings/reopen-month/`) y **recálculo en cascada sin duplicar ahorro**.
  - Transferencias de ahorro (`POST /api/v1/savings/transfer/`), gráfica SVG responsiva, tabla histórica con `% ahorrado` y metas con barra de avance + Toast de meta alcanzada.
- **Fase 4 (Texto natural, gastos hormiga, Swipe, respaldos y PWA)**:
  - **Registro con texto natural** (`POST /api/v1/transactions/parse/`): interpreta frases como *"almuerzo 22k nequi"* o *"pago finde 350k efectivo"* mostrando vista previa antes de confirmar.
  - **Detector de gastos hormiga** (`GET /api/v1/analytics/leaks/`): umbral configurable, fugas principales y ahorro anual estimado si bajan un 20%.
  - **Clasificación rápida Swipe + botones** (`needs_review`): bandeja táctil con deslizamiento y botones accesibles.
  - **Exportación CSV segura** (neutralizando inyección de fórmulas `=`, `+`, `-`, `@`) y **Respaldo / Restauración JSON** validados y aislados al usuario actual.
  - **PWA v1**: Service Worker (`public/sw.js`) + manifiesto instalable, modo **solo consulta sin conexión** y borrado automático de caché de datos al cerrar sesión.

## Puesta en marcha

### 1. Base de datos PostgreSQL 16
```powershell
docker compose up -d
```
Copia `backend/.env.example` a `backend/.env` si necesitas ajustar credenciales locales.

### 2. Backend (Django)
```powershell
cd backend
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py runserver
```

### 3. Frontend (React + Vite)
```powershell
cd frontend
npm run dev
```
Abre `http://localhost:5173`. *(Para probar la instalación PWA y el Service Worker, usa `npm run build` seguido de `npm run preview`).*

## Pruebas automáticas (24 tests)
```powershell
backend\.venv\Scripts\python.exe backend\manage.py test finance.tests -v 3 --noinput
```
