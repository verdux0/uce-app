# Seguridad: qué hay implementado

| Medida | Dónde |
|---|---|
| HTTPS | Lo pone el proxy inverso en producción (nginx, Caddy…). La cookie es `Secure` en producción. |
| Contraseñas con `scrypt` (N=2¹⁷) y sal propia | `server/src/modules/auth/passwords.ts` |
| Sesiones con token aleatorio; en la BD solo el hash | `server/src/modules/auth/sessions.ts` |
| Sesiones que se pueden listar y revocar; se revocan al cambiar o restablecer la contraseña y al desactivar la cuenta | `account-routes.ts`, `users/routes.ts` |
| Límite de intentos: 5 por cuenta y 20 por IP cada 15 minutos (login, registro, recuperación) | `auth/routes.ts` |
| Respuestas que no revelan si un correo existe | registro y recuperación |
| Tiempo de respuesta igualado cuando el usuario no existe | `getDummyHash()` |
| CSRF: cookie `SameSite=Lax`, cabecera `X-Requested-With` obligatoria y comprobación de `Origin` | `http/auth.ts` → `csrfProtection` |
| XSS: React escapa la salida, CSP estricta (`default-src 'self'`) y cero estilos o scripts inline | `app.ts` (helmet) |
| Validación de todas las entradas en el servidor (zod) y restricciones en la BD | cada `routes.ts` y migraciones |
| Errores al usuario sin detalles internos | `http/errors.ts` |
| Permisos comprobados en el servidor en cada ruta | `requirePermission()` |
| Solo `security.manage` reparte permisos de seguridad. Nadie cambia sus propios roles | `users/routes.ts` |
| Registro de seguridad: logins, fallos, accesos denegados, cambios de roles y permisos, acciones de administración, forzado de estados | `security_log` |
| Alerta básica: el 5.º fallo seguido de una cuenta se marca como `critical` | `auth/routes.ts` |
| Tipografía autoalojada: no se envían IPs a Google | `client/src/main.tsx` |
| Firmas cifradas con AES-256-GCM en tabla aparte; DNI/NIE completos rechazados | `signatures/routes.ts`, `http/crypto.ts` |
| Personas: búsqueda enmascarada en la mesa; ficha completa solo con `people.view` | `people/routes.ts` |
| Registro de accesos a datos sensibles (ver, exportar, corregir, borrar) | `sensitive_access_log` |
| Interruptores de función comprobados en el servidor; cada cambio se registra como `critical` | `settings/routes.ts` |
| Para registrar en una mesa hay que asistir a ella y que esté activa | `tools/access.ts` |
| Servicios de terceros (OpenStreetMap, Wikimedia, Google) solo desde el servidor; la CSP sigue en `'self'` | `geo/external.ts` |
| Enlaces cortos: solo redirecciones a dominios de Google, máximo 5 saltos (anti-SSRF) | `resolveShortLink` |
| Imágenes subidas o descargadas: tipo real por sus primeros bytes, tamaño máximo y tipos permitidos | `detectImageType` |
| Portadas sin metadatos (EXIF/GPS): se vuelven a codificar en el navegador | `client/src/lib/images.ts` |

## Pendiente (fase 6)

- Avisos activos a los administradores de seguridad (por correo).
- Panel de incidentes.
- Bloqueo temporal manual de cuentas y funciones.

## Puesta en producción: lista mínima

- [ ] `NODE_ENV=production`, `APP_URL` con https y SMTP configurado.
- [ ] `SIGNATURES_KEY` generada y guardada en un gestor de secretos, con copia de seguridad.
- [ ] PostgreSQL en la UE, con copias de seguridad diarias cifradas y contrato de encargado de tratamiento.
- [ ] Proxy inverso con TLS y redirección de http a https.
- [ ] Usuario de BD con los privilegios mínimos.
- [ ] Primer administrador: `npm run grant-role -w server -- correo admin`. Queda registrado como `critical`.
