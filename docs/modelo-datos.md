# Modelo de datos

PostgreSQL 17. El esquema lo definen las migraciones en [`server/migrations/`](../server/migrations), que mandan sobre este documento si no coinciden.

## Implementado (fases 1 y 2)

```
users ─┬─< sessions               (solo el hash SHA-256 del token)
       ├─< email_tokens           (verificar correo / recuperar contraseña; un solo uso)
       ├─< user_roles >── roles ─< role_permissions >── permissions
       ├─< user_permissions >── permissions      (permisos sueltos)
       ├─< activity_tables (organizer_id)
       └─< table_attendance >── activity_tables  UNIQUE (table_id, user_id)

security_log   (qué, cuándo y quién; sin secretos)
schema_migrations
```

| Tabla | Notas |
|---|---|
| `users` | `account_status`: `pending` (sin confirmar el correo), `active` o `disabled`. Guarda `privacy_accepted_at` como constancia del consentimiento (D-010). |
| `roles` / `permissions` | Los permisos son la unidad y los roles se editan desde el panel. `is_default` marca el rol que se asigna al registrarse. |
| `user_effective_permissions` | Vista con los permisos de los roles más los permisos sueltos. |
| `activity_tables` | La mesa. El estado **no se guarda**: lo calcula `table_status(starts_at, ends_at, status_override)`. El override solo lo pone `tables.manage` y queda registrado. |
| `table_attendance` | Una fila por mesa y usuario. Cancelar rellena `cancelled_at`; volver a asistir la reactiva. |
| `security_log` | Para los intentos de login fallidos guarda un hash del correo (`metadata.account`), no el correo. |

### Garantía de capacidad

`attend()` (en `server/src/modules/tables/service.ts`) hace todo en una sola transacción:

1. `SELECT … FROM activity_tables WHERE id = $1 FOR UPDATE`: bloquea la fila de la mesa.
2. Comprueba el estado y si el usuario ya asiste. Si ya asiste, no hace nada (es idempotente).
3. Cuenta los asistentes activos. Si no quedan plazas, devuelve 409 `table_full`.
4. Hace `INSERT … ON CONFLICT (table_id, user_id) DO UPDATE` para reactivar si había cancelado.

Las peticiones a la misma mesa se ejecutan **en serie**, así que dos personas no pueden ocupar la misma última plaza. Lo comprueba la prueba `CONCURRENCIA` (20 peticiones simultáneas para 5 plazas).

## Fase 3 (migración `004_table_tools.sql`)

| Tabla | Notas |
|---|---|
| `people` | Ficha de contacto. Solo el nombre es obligatorio. `phone_digits` es una columna generada para detectar duplicados. Guarda `consent_purpose` y `consent_at`. |
| `table_people` | Persona registrada en una mesa, con `UNIQUE (table_id, person_id)`. |
| `signature_campaigns` | `form_schema` (JSON) define los campos: `text`, `number`, `date` o `checkbox`, como máximo 20. |
| `signature_records` | Metadatos de la firma, sin su contenido. |
| `signature_form_data` | Contenido cifrado (`iv`, `auth_tag`, `ciphertext`). Se borra en cascada con la firma. |
| `products` | Catálogo. Las categorías son `publications`, `souvenirs` y `electoral_packs`. |
| `sales` / `sale_items` | `unit_price_cents` histórico en cada línea. El comprador es anónimo (`person_id` nulo). |
| `propaganda_records` | Material y cantidad. |
| `feature_flags` | `signatures_enabled` y `affiliation_enabled`. |
| `sensitive_access_log` | Quién ve, exporta, corrige o borra datos sensibles. |

El resumen de cada mesa se calcula con subconsultas agregadas en `tables/service.ts` y nunca devuelve filas personales.

## Ubicación y portadas (migración `005_places_and_covers.sql`)

| Cambio | Notas |
|---|---|
| `activity_tables.maps_url` | Enlace de Google Maps tal como se pegó. |
| `activity_tables.place_wikidata` | Lugar de Wikidata elegido en la búsqueda (para la foto). |
| `table_images` | Foto de referencia descargada por el servidor, con `credit_url` (autoría y licencia en Commons). |
| `signature_campaigns.starts_on` / `ends_on` | Fechas opcionales. «En curso» = activa y dentro de sus fechas. |
| `campaign_covers` | Portada de la campaña (JPG, PNG o WebP). |

## Fase 4 (migración `006_functions_events_library.sql`)

| Tabla | Notas |
|---|---|
| `table_function_types` | Catálogo ampliable de funciones de mesa. `requires_campaign` marca las que necesitan campaña (firmas). |
| `activity_table_functions` | Funciones activas de cada mesa, con `campaign_id` y `config`. Un trigger impide firmas sin campaña. |
| `signature_campaigns.goal` | Objetivo de firmas (opcional). `document_template_id` ya apunta a `documents`. |
| `event_categories` / `events` | Eventos con categoría, fechas (fin opcional), lugar y enlace de Google Maps. |
| `documents` / `document_files` | Biblioteca: enlace y/o fichero (PDF, JPG, PNG o WebP). |

Cada firma (`signature_records`), venta (`sales`) y contacto (`table_people`) guarda mesa, `created_by` y `created_at`.

## Previsto

- **Afiliación:** tabla aparte, cifrada y con acceso restringido. Su interruptor ya existe.
