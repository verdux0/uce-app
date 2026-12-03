# UCE App

Aplicación web interna de UCE para el trabajo cotidiano: mesas, asistencia y, en próximas fases, personas, firmas, ventas, propaganda, eventos y biblioteca. Funciona primero en el móvil.

**Estado:** fases 0–3. Hay cuentas, roles y permisos, registro de seguridad, mesas con asistencia y herramientas de mesa (personas, firmas, ventas y propaganda). Ver [`CHANGELOG.md`](CHANGELOG.md).

**Demo:** https://verdux0.github.io/uce-app/. Usa datos ficticios guardados en el navegador, no tiene servidor y se entra eligiendo una cuenta de ejemplo (D-016).

## Stack

- **Cliente:** React + Vite + TypeScript (`client/`).
- **Servidor:** Node ≥ 22.18 + Express 5 + TypeScript sin paso de compilación (`server/`).
- **Base de datos:** PostgreSQL 17.

El porqué de cada decisión está en [`docs/decisiones.md`](docs/decisiones.md).

## Puesta en marcha (desarrollo)

Requisitos: Node 22.18 o superior y Docker.

```bash
npm install
cp .env.example .env        # ya viene con valores de desarrollo
npm run db:up               # PostgreSQL en Docker (puerto 5433)
npm run migrate
npm run seed:demo           # opcional: cuentas y mesas FICTICIAS de demostración
npm run dev                 # servidor en :3100 y cliente en http://localhost:5173
```

Las cuentas de demostración usan la contraseña `demo-uce-2026` (solo en local; el script se niega a ejecutarse en producción):

- `admin@demo.local`: administración y seguridad.
- `creador@demo.local`: creador de mesas.
- `militante@demo.local`: militante (ve Mesas, asiste y registra).
- `usuario@demo.local`: usuario registrado (sin acceso a Mesas).

Sin SMTP configurado, los enlaces de verificación y recuperación aparecen en la consola del servidor.

### Primer administrador

Regístrate en la app y, después:

```bash
npm run grant-role -w server -- tu@correo.org admin
```

A partir de ahí, los roles se gestionan desde **Administración**.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor y cliente con recarga automática |
| `npm test` | Pruebas del servidor contra PostgreSQL real (base `uce_test`) |
| `npm run typecheck` | Comprobación de tipos de servidor y cliente |
| `npm run build` | Compila el cliente en `client/dist` |
| `npm run build:demo` | Compila la demo para GitHub Pages (datos ficticios, base `/uce-app/`) |
| `npm start` | Servidor de producción: sirve la API y el cliente compilado |

## Producción

1. `npm ci && npm run build`.
2. Variables de entorno: `NODE_ENV=production`, `DATABASE_URL`, `APP_URL` (https), `SMTP_*` y `SIGNATURES_KEY`. Guarda `SIGNATURES_KEY` en un gestor de secretos: si se pierde, las firmas cifradas no se pueden leer.
3. `npm start` detrás de un proxy inverso con TLS. Las migraciones se aplican solas al arrancar.

Lista de comprobación de seguridad: [`docs/seguridad.md`](docs/seguridad.md). Firmas y afiliación nacen desactivadas; las activa un administrador en Administración → Ajustes (D-013).

## Estructura

```
client/src/
  app/          router, sesión, layout (barra inferior en móvil / menú lateral en escritorio)
  components/   sistema único de componentes (ui.tsx, Toast)
  lib/          api, fechas, useQuery, useForm
  modules/      auth, dashboard, tables, account, admin, security, contact, menu, events, library
  styles/       tokens.css (paleta de uce.es) y base.css
server/
  migrations/   SQL versionado
  src/http/     auth, CSRF, permisos, errores
  src/modules/  auth, users, roles, tables, security
  test/         pruebas de integración (incluida la concurrencia de la asistencia)
docs/           propuesta, decisiones, modelo de datos, seguridad
```

## Reglas para contribuir

- Una rama por funcionalidad y PR con las pruebas en verde.
- Toda decisión técnica va a `docs/decisiones.md`.
- **Nunca** se suben `.env`, credenciales ni datos personales reales.
