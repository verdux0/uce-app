# UCE App: propuesta técnica (fase 0)

26 nov 2026 · Respuesta a la «primera tarea» (apartado 9.4 del prompt maestro).

> **Actualización 26 nov 2026: propuesta aprobada con cambios.** El backend es **Node + Express + PostgreSQL propio** en lugar de Supabase. Las decisiones vigentes están en [`decisiones.md`](decisiones.md), que manda sobre este documento cuando no coincidan. Los apartados 2, 3 y 5 de aquí abajo hablan de Supabase y quedan como histórico.

---

## Resumen

| Pregunta | Recomendación |
|---|---|
| Stack | React + Vite + **TypeScript**, CSS Modules con tokens globales |
| Arquitectura | Una SPA modular más una base de datos que aplica las reglas. Sin servidor propio |
| Backend | **Supabase** (PostgreSQL gestionado, región UE) con RLS y funciones SQL |
| Base de datos | PostgreSQL 15+, con migraciones SQL versionadas en el repo |
| Datos sensibles | Esquemas separados (`contact`, `signatures`, `affiliation`), cifrado de columnas y registro de accesos |
| MVP | Fases 0 a 2: cuentas, permisos, navegación, dashboard, registro de seguridad básico y mesas completas |
| Paleta | Extraída de uce.es: rojo `#C8102E`, negro `#212121`, gris `#5F5F5F`, fondo `#F7F7FB`, tipografía Poppins |

---

## 1. Stack, y por qué TypeScript

- **React 19 + Vite**: es lo que pide el prompt, la comunidad es enorme y el build es rápido. Sin Next.js, porque no hace falta renderizar en servidor en una app interna detrás de un login.
- **TypeScript** en vez de JavaScript:
  - Supabase genera los tipos de la base de datos (`supabase gen types`). Si alguien renombra una columna, el compilador lo detecta antes de que falle en producción.
  - El modelo tiene muchas entidades relacionadas, y los tipos hacen que los refactors sean seguros, que es lo que importa para la mantenibilidad.
  - Con Vite el coste es casi nulo: no hace falta configurar nada.
  - Modo `strict`, pero sin tipos rebuscados. Si un tipo cuesta más de entender que el código, se simplifica.
- **Estilos**: CSS Modules (vienen con Vite) más un único `tokens.css` con variables. Sin Tailwind ni librería de componentes: hacen falta unos 8 componentes propios.
- **Dependencias de partida** (lista cerrada; cualquier añadido se justifica en `docs/`):

  | Paquete | Para qué |
  |---|---|
  | `react`, `react-dom` | UI |
  | `react-router` | Navegación |
  | `@supabase/supabase-js` | Cliente de datos y autenticación |
  | `lucide-react` | Iconos (se importan uno a uno) |
  | `vitest`, `@testing-library/react` | Pruebas (solo en desarrollo) |
  | `supabase` (CLI) | Base de datos local, migraciones y tipos (solo en desarrollo) |

## 2. Arquitectura: un monolito modular de dos piezas

```
[ Navegador: SPA React ]  --HTTPS-->  [ Supabase (UE) ]
   UI y navegación                       Auth (sesiones, verificación, recuperación)
   No toma decisiones de seguridad       PostgreSQL + RLS: todas las reglas de permisos
                                         Funciones SQL: operaciones atómicas (asistir, ventas…)
                                         Storage privado: biblioteca
                                         Edge Functions: solo si algo no cabe en SQL
```

- **Las reglas viven en la base de datos.** Permisos (RLS), capacidad de las mesas, unicidad y validaciones están en PostgreSQL. El frontend solo muestra u oculta cosas por comodidad; nunca es la barrera de seguridad.
- Las operaciones con lógica (asistir, cancelar, registrar una venta con sus líneas, forzar un estado) son **funciones SQL** (`rpc`), y cada una se ejecuta en una sola transacción.
- Sin servidor Node propio en el MVP: es una pieza menos que actualizar, parchear y vigilar.
- **Despliegue**: el frontend es estático (Cloudflare Pages, Netlify o similar, desplegado desde GitHub Actions). No guarda ningún dato. GitHub Pages solo para la demo con datos ficticios.
- **Entornos**: `local` (Supabase CLI en Docker), `staging` y `producción`, cada uno un proyecto Supabase distinto. Producción no se comparte nunca con pruebas.

## 3. Backend propio o servicio gestionado

**Recomiendo Supabase**, porque es lo que menos mantenimiento exige sin rebajar la seguridad:

| Necesidad del prompt | Con Supabase | Con Express propio |
|---|---|---|
| Registro, verificación de correo, recuperación, sesiones y su revocación | Incluido | Hay que programarlo y mantenerlo |
| Hash de contraseñas, límite de intentos, CAPTCHA | Incluido (bcrypt, rate limits configurables, hCaptcha/Turnstile) | Hay que programarlo |
| Permisos en servidor | RLS: reglas declarativas al lado de los datos | Middleware en cada ruta (se olvida fácilmente) |
| Archivos con acceso autenticado | Storage privado con URLs firmadas de caducidad corta | Hay que montarlo |
| Infraestructura (parches, copias, TLS) | Gestionada | A cargo de UCE |

**Riesgos y cómo cubrirlos:**

- *Dependencia del proveedor*: todo es PostgreSQL estándar con migraciones SQL en el repo. Se puede llevar a Supabase autoalojado o a un PostgreSQL con API propia sin rehacer el modelo.
- *RGPD*: un servicio gestionado no garantiza el cumplimiento por sí solo. Antes de meter datos reales hay que:
  1. Crear el proyecto en una **región UE** (Frankfurt `eu-central-1` o Irlanda `eu-west-1`).
  2. Firmar el **DPA** (contrato de encargado de tratamiento) de Supabase.
  3. Revisar sus subencargados y las **transferencias internacionales**: Supabase es una empresa de EE. UU., así que hay que comprobar las cláusulas contractuales tipo o el DPF. Esto lo valida la parte jurídica.
  4. Usar el **plan de pago** en producción. El gratuito pausa los proyectos inactivos y no tiene copias de seguridad diarias.
- *Pendiente de verificar en la fase 0*: si los **intentos de login fallidos** se pueden volcar a nuestro `security_log` con el plan elegido (vía `auth.audit_log_entries` o los Auth Hooks). Si no se puede, se lee el registro de auditoría de Auth desde una tarea programada. Lo confirmo con un proyecto de prueba antes de prometerlo.

## 4. Modelo de datos

Parto de 7.3 y organizo las entidades en **esquemas de PostgreSQL** según su sensibilidad. Cada esquema tiene permisos propios, así la separación que pide el RGPD es estructural y no depende de que cada consulta esté bien hecha.

| Esquema | Tablas | Quién accede |
|---|---|---|
| `public` | `profiles` (usuario), `roles`, `permissions`, `role_permissions`, `user_roles`, `user_permissions`, `tables`, `table_attendance`, `events`, `products`, `sales`, `sale_items`, `propaganda_records`, `documents` | Según RLS y permisos |
| `contact` | `people` | `people.view` / `people.manage` |
| `signatures` | `campaigns`, `signature_records`, `signature_form_data` (cifrada) | `signatures.*`. **Desactivado en producción** |
| `affiliation` | `affiliations` (cifrada) | Solo administradores. **Desactivado en producción** |
| `audit` | `security_log`, `sensitive_access_log` | Solo inserción desde funciones; lectura con `security.view` |

**Decisiones clave:**

- **Usuario**: `auth.users` (de Supabase) guarda las credenciales. `public.profiles` guarda `display_name` y `account_status`, con el mismo `id`.
- **Permisos**: una sola función `has_permission('tables.create')`. Mira los permisos de los roles del usuario y los permisos sueltos que tenga, y la usan todas las políticas RLS. Los roles y permisos se editan desde el panel como filas de la base de datos, sin tocar código.
- **Estado de una mesa**: no se guarda. Se calcula en una vista con `starts_at`/`ends_at` y `now()`; si existe `status_override`, manda ese. Forzar el estado se hace con una función que exige permiso y escribe en `security_log`.
- **Asistencia atómica**:
  - `UNIQUE (table_id, user_id)` en la tabla de asistencia.
  - La función `attend_table(id)` bloquea la fila de la mesa (`SELECT … FOR UPDATE`), cuenta los asistentes activos, comprueba la capacidad y el estado, e inserta (o reactiva si estaba cancelada). Todo en una transacción.
  - Así, dos personas no pueden ocupar la última plaza a la vez. Hay una prueba de concurrencia específica para esto.
- **Ventas**: `sale_items.unit_price` copia el precio en el momento de la venta. `sales.total_amount` se puede editar, como pide el prompt. Venta y líneas se guardan con una sola llamada (`record_sale`).
- **Persona**: `id` UUID propio. Al crearla, se buscan coincidencias por teléfono o correo (normalizados) para avisar de posibles duplicados. Nunca se fusiona nada automáticamente.
- **Formularios de campaña**: `campaigns.form_schema` es un JSON con campos simples (texto, fecha, casilla). Los datos rellenados van en `signature_form_data`, una tabla separada de `people` y cifrada.
- **Deshacer**: el último registro de cada herramienta (persona, firma, venta, propaganda) lo puede borrar o corregir su autor mientras la mesa está activa. Esto se controla con RLS (`created_by = auth.uid()` y mesa activa).
- **Fechas**: todas en `timestamptz`, y se muestran en `Europe/Madrid`.

Antes de programar los módulos, el diagrama entidad-relación completo y las migraciones iniciales irán en `docs/modelo-datos.md`.

## 5. Medidas concretas de protección de datos

1. **Separación por esquemas** (ver 4). El contacto, las firmas y la afiliación nunca están en la misma tabla, y los permisos de cada uno son distintos.
2. **RLS activado en todas las tablas**, empezando por «denegar todo». Una prueba en CI falla si alguna tabla queda sin RLS.
3. **Cifrado**:
   - En tránsito: HTTPS siempre.
   - En reposo: el disco de Supabase va cifrado (AES-256).
   - En firmas y afiliación, además, cifrado de columna con `pgcrypto`. La clave está en Supabase Vault y solo pueden usarla funciones `SECURITY DEFINER` que comprueban el permiso antes.
4. **Interruptores de función** en la tabla `feature_flags`: `signatures_enabled` y `affiliation_enabled` valen `false` en producción. Las funciones SQL los comprueban, así que no basta con ocultar el botón en la UI.
5. **Registro de accesos sensibles**: leer o exportar personas, firmas o afiliaciones solo es posible a través de funciones que anotan quién, qué y cuándo en `audit.sensitive_access_log`.
6. **Minimización**:
   - Solo el nombre es obligatorio en una persona.
   - Las restricciones `CHECK` rechazan patrones de DNI completos en los campos libres de los formularios de campaña.
   - Las imágenes de documentos de identidad no se aceptan en Storage.
7. **Estadísticas solo agregadas**: los resúmenes salen de vistas que devuelven recuentos y sumas, nunca filas personales.
8. **Conservación**: la tabla `retention_policies` (tipo de dato y plazo) y una tarea programada (`pg_cron`) que borra o anonimiza lo caducado. **Los plazos concretos los decide la parte jurídica.**
9. **Derechos RGPD**: funciones de administración para exportar los datos de una persona (acceso), corregirlos, suprimirlos y marcar oposición. Cada uso queda registrado.
10. **Biblioteca**: bucket privado. Los archivos se descargan con URLs firmadas que caducan en minutos.
11. **Seguridad de base**:
    - Límite de intentos y CAPTCHA en el login.
    - Contraseñas de 10 caracteres como mínimo, comprobadas contra filtraciones (HaveIBeenPwned, disponible en Supabase).
    - CSP estricta en el frontend. React escapa la salida y no se usa `dangerouslySetInnerHTML`.
    - Mensajes de error genéricos al usuario.
    - Sin claves de servicio en el frontend.
12. **Repositorio**: `.env` en `.gitignore`, datos de prueba sintéticos, y escaneo de secretos (gitleaks) en GitHub Actions.
13. **Incidentes**: `docs/respuesta-incidentes.md` con los pasos (detectar, contener con las acciones rápidas, evaluar, notificar a la AEPD en 72 h si procede, revisar).

## 6. Organización del frontend

```
src/
  app/            arranque, router, proveedor de sesión, layout (barra inferior en móvil / lateral en escritorio)
  components/     Button, Card, Field, Modal, Toast (con «Deshacer»), List, Badge, EmptyState
  modules/
    auth/         login, registro, recuperar contraseña, mi cuenta
    dashboard/
    tables/       lista, ficha + ASISTIR, pantalla de trabajo, gestión
    people/ signatures/ sales/ propaganda/   (fase 3; carpetas vacías listas)
    events/ library/ admin/ security/
  lib/            supabase.ts, permissions.ts (usePermission), dates.ts
  styles/         tokens.css, base.css
supabase/
  migrations/     SQL versionado
  tests/          pruebas de base de datos (RLS, capacidad)
docs/
```

- Cada módulo tiene `pages/`, `components/` y un `api.ts`, que es el único sitio que habla con Supabase.
- Sin capa de estado global: la sesión va en un contexto de React, y los datos se piden por pantalla con un hook pequeño propio (`useQuery`, unas 40 líneas). Si más adelante hace falta caché compartida, se añade TanStack Query y se justifica.
- Las rutas de Administración y Seguridad solo se registran si hay permiso, y además RLS las protege en servidor.

## 7. Qué entra exactamente en el MVP (fases 0 a 2)

**Entra:**

- **Fase 0**: repositorio, README, `docs/`, CI (lint, tipos, pruebas, gitleaks), Supabase local y de staging, migraciones iniciales, tokens de diseño.
- **Fase 1**:
  - Registro, login y logout, verificación de correo, recuperación de contraseña.
  - «Mi cuenta» (nombre, contraseña, cerrar mis otras sesiones).
  - Desactivar cuentas (admin).
  - Roles y permisos editables desde el panel, más permisos sueltos.
  - Los cinco roles iniciales.
  - Navegación responsive y dashboard (mesas activas y próximas, accesos rápidos).
  - `security_log` (login, cambios de permisos, acciones de admin, accesos denegados).
  - Página «Contáctanos» (estática).
- **Fase 2**:
  - Crear, editar y borrar mesas (`tables.*`).
  - Lista de mesas (activas primero, luego próximas, y las finalizadas en otra pestaña) y su ficha.
  - **ASISTIR** atómico con contador, cancelar asistencia y aviso de mesa llena.
  - Estados calculados, forzado de estado por un admin (registrado) y finalizar.
  - Lista de asistentes, visible para el organizador y para `tables.manage`.
  - Pantalla de trabajo con sus 4 botones como estructura (llevan a «Próximamente» hasta la fase 3).
  - Historial básico.

**No entra:** herramientas de mesa (fase 3), eventos y biblioteca (fase 4), mapa, panel de seguridad avanzado, ni nada de la lista «fuera de alcance». Las coordenadas de la mesa se guardan, pero sin mapa.

## 8. Paleta de uce.es como tokens CSS

**Cómo la he sacado**: descargué la portada de uce.es y las hojas de Elementor (`/wp-content/uploads/elementor/css/post-*.css`) y extraje las variables `--e-global-*`. Luego conté los colores más usados en botones y cabecera.

**Lo que hay en el kit de Elementor:**

| Variable de uce.es | Valor |
|---|---|
| `--e-global-color-primary` | `#212121` (casi negro) |
| `--e-global-color-secondary` | `#E6001E` (rojo) |
| `--e-global-color-text` | `#5F5F5F` |
| `--e-global-color-accent` | **no está definido** |
| Otros globales | `#F7F7FB`, `#FFFFFF`, `#323235`, `#181818`, `#121416` |
| Más usado en botones y degradados | `#C8102E` (43 usos) → `#FF002A` |
| Botón destacado | `#FFC72C` (amarillo) con texto oscuro |
| Tipografía | **Poppins** (300/400/500/600), cuerpo 16 px / 24 px |

Ojo: en uce.es el «primary» es el negro y el rojo es el «secondary». En la app propongo que el rojo sea el color de acción (el botón «Asistir»), porque es el color de marca reconocible. Para el rojo uso `#C8102E`, que es el más usado y contrasta mejor que `#E6001E`.

```css
:root {
  /* Marca (uce.es) */
  --color-primary:       #C8102E; /* botón principal, nav activa, enlaces */
  --color-primary-dark:  #A30D25; /* hover/pulsado (derivado) */
  --color-secondary:     #212121; /* botones secundarios, cabeceras (= primary de uce.es) */
  --color-accent:        #FFC72C; /* contadores, destacados. SIEMPRE con texto oscuro */
  --color-text:          #212121; /* texto principal */
  --color-text-muted:    #5F5F5F; /* texto secundario (= text de uce.es) */
  --color-bg:            #F7F7FB;
  --color-surface:       #FFFFFF;
  --color-border:        #C1C1C1; /* solo decorativo; los controles usan --color-text-muted */
  /* Estados (accesibles, no de uce.es) */
  --color-success:       #1E7B34;
  --color-error:         #B00020;
  --color-info:          #007585; /* turquesa de uce.es (#00879B) oscurecido para cumplir AA */
  --color-on-primary:    #FFFFFF;
  --color-on-accent:     #212121;
  /* Tipografía */
  --font-family: "Poppins", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-size-base: 1rem;   /* 16 px */
  --line-height-base: 1.5;
  /* Tamaños */
  --tap-target: 48px;
  --radius: 12px;
}
```

**Comprobación de contraste (WCAG 2.x; calculado, no estimado):**

| Combinación | Ratio | Texto AA (4,5) | UI AA (3) |
|---|---|---|---|
| Blanco sobre `--color-primary` `#C8102E` | 5,88 | ✅ | ✅ |
| Blanco sobre `--color-primary-dark` `#A30D25` | 7,95 | ✅ | ✅ |
| `#C8102E` (enlace) sobre fondo `#F7F7FB` | 5,51 | ✅ | ✅ |
| `#212121` sobre blanco / sobre `#F7F7FB` | 16,10 / 15,07 | ✅ | ✅ |
| `#5F5F5F` sobre blanco / sobre `#F7F7FB` | 6,39 / 5,98 | ✅ | ✅ |
| `#212121` sobre `--color-accent` `#FFC72C` | 10,32 | ✅ | ✅ |
| `#FFC72C` sobre blanco | 1,56 | ❌ | ❌ → nunca como texto o icono sobre blanco |
| Blanco sobre `#E6001E` (rojo de Elementor) | 4,79 | ✅ (justo) | ✅ → descartado en favor de `#C8102E` |
| Blanco sobre `--color-success` / `--color-error` | 5,33 / 7,33 | ✅ | ✅ |
| `#00879B` (turquesa original) sobre blanco | 4,25 | ❌ | ✅ → se usa `#007585` (5,41) |
| `#C1C1C1` (borde) sobre blanco | 1,80 | n/a | ❌ → solo decorativo |

**Nota de accesibilidad**: el color de error y el primario son rojos parecidos. No es un problema porque los errores siempre llevan icono y texto (regla 6.4), pero lo dejo anotado.

---

## Decisiones pendientes (necesito tu confirmación)

1. **Supabase como backend**, con plan de pago en producción. La alternativa es Node + Express + PostgreSQL propio: más control, mucho más mantenimiento.
2. **El rojo como color de acción**, invirtiendo el primary/secondary de Elementor.
3. **Hosting del frontend estático**. Propongo Cloudflare Pages; da igual cuál siempre que sea HTTPS, porque no aloja datos.
4. **Funciones del rol «Afiliado»**: siguen sin definir. En el MVP el rol existe sin permisos extra.
5. **Lista de asistentes**: ¿la ve cualquier asistente o solo el organizador y la gestión? Propongo lo segundo, por minimización.
6. **Canales de «Contáctanos»**: necesito los enlaces oficiales.
7. **Pendiente jurídico** (bloquea firmas y afiliación con datos reales, no el MVP): base jurídica y condición del art. 9, plazos de conservación, textos informativos, EIPD y validación de las transferencias de Supabase.

Cuando lo apruebes, empiezo por la fase 0 (repositorio, CI, Supabase local, migraciones de usuarios y permisos y mesas, tokens) y sigo con la estructura general y el sistema de mesas.
