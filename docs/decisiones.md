# Registro de decisiones

Cada decisión técnica, con fecha y motivo. Las más recientes van arriba. Si una decisión cambia, se añade una nueva entrada; las antiguas no se borran.

---

## D-019 · Funciones de mesa, permisos de Mesas, eventos, biblioteca y panel de datos (3 dic 2026)

- **Mesas solo para militantes o con permiso:**
  - El rol por defecto («Usuario registrado») deja de tener `tables.view`. Lo tienen «Militante» (antes «Afiliado», misma clave `affiliate`), «Creador de mesas», «Administrador» y «Admin. de seguridad».
  - **Ver mesas** = `tables.view`; **editar mesas** = `tables.edit` (las que organiza; `tables.manage`, cualquiera). Se mantienen `tables.create` y `tables.delete` como granularidad extra.
  - Se exige en el servidor (lista, ficha, asistir, herramientas, deshacer) y en el cliente (navegación y rutas, también entrando por URL).
- **Funciones de la mesa:** catálogo `table_function_types` (firmas, contactos, venta, propaganda) y `activity_table_functions` por mesa.
  - Añadir una función = una fila en el catálogo + su herramienta en la app. `config` (jsonb) queda para ajustes futuros.
  - «Recoger firmas» exige campaña: lo comprueban la API **y un trigger** en la base de datos. No se puede asociar una campaña cerrada nueva.
  - Registrar exige que la mesa tenga la función activa (409 `function_disabled`). La firma usa siempre la campaña de la mesa.
  - Las mesas que ya existían conservan contactos, venta y propaganda; firmas, con la campaña de su última firma.
- **Campañas:** nuevo `goal` (objetivo). El registro de la campaña (`/admin/firmas?campana=…`) muestra todas sus firmas, de cualquier mesa, con quién y cuándo.
- **Eventos:** tabla `events` con `event_categories` (asambleas, charlas, movilizaciones, formación, otros). Mesas y campañas aparecen en Eventos como categorías propias. Los interruptores guardan las categorías **ocultas** en `localStorage` (una categoría nueva sale activada).
- **Biblioteca:** `documents` (enlace) y `document_files` (PDF o imagen ≤ 10 MB, en la base de datos como las portadas). El tipo se comprueba por los primeros bytes; los PDF se sirven como descarga.
- **Panel de datos:** permiso nuevo `data.explore` (solo «Administrador»). Solo lectura, consultas parametrizadas, 25 filas por página y exportación CSV de hasta 5000 filas (separador «;», BOM, celdas con `=+-@` neutralizadas). Contactos exige además `people.view` y firmas `signatures.view`; consultarlos o exportarlos queda en `sensitive_access_log` y cada exportación en `security_log`. El contenido cifrado de las firmas no se muestra.
- **Tarjetas plegables:** `<details>` nativo; el estado se guarda por tarjeta (no por mesa) en `localStorage`.

## D-018 · Campañas de firmas como eventos, con portada (26 nov 2026)

- Las campañas tienen **fecha de inicio y de fin opcionales**.
  - Están **en curso** si están activas y dentro de sus fechas. Solo en ese caso se pueden recoger firmas, y lo comprueba el servidor.
  - El **inicio** muestra las campañas en curso y las próximas, ordenadas por la fecha de fin, junto a las mesas.
- **Portada:** la sube `signatures.manage` y se guarda en `campaign_covers`, en la base de datos, hasta que exista la biblioteca (fase 4).
  - El cliente reduce la imagen (máximo 1600 px) y la vuelve a codificar como JPEG. Así se pierden los metadatos EXIF, incluida la **ubicación GPS** del móvil.
  - El servidor acepta solo JPG, PNG o WebP de hasta 3 MB, y comprueba el **tipo real por sus primeros bytes**, no por la cabecera.

## D-017 · Ubicación de las mesas: enlace, búsqueda e imagen de referencia (26 nov 2026)

- **Enlace de Google Maps:**
  - Se leen las coordenadas de los formatos habituales (`/@lat,lng`, `!3d…!4d…`, `?q=`, `?ll=`, `api=1&query=`, coordenadas sueltas). El lector está en `shared/maps-link.ts` y lo comparten servidor y cliente.
  - El enlace se guarda (`maps_url`) y se muestra como «Abrir en Google Maps». Si solo hay coordenadas, se genera un enlace.
  - Los **enlaces cortos** (`maps.app.goo.gl`) los resuelve el servidor. Solo sigue redirecciones hacia dominios de Google (protección **SSRF**) y como máximo 5 saltos.
- **Buscar zona por nombre:** con **Nominatim** (OpenStreetMap), sin librería. Se busca al pulsar un botón, porque sus normas no permiten búsqueda mientras se escribe.
  - Para cumplir sus normas: 1 petición por segundo en cola, caché de 24 h, User-Agent identificable y un límite de 30 búsquedas por minuto y usuario.
  - Resultados limitados a España.
- **Imagen de referencia:**
  - Si el lugar elegido tiene Wikidata con foto (P18), el servidor descarga una miniatura de **Wikimedia Commons** y la guarda en `table_images`, con el enlace a la autoría y la licencia.
  - Si no hay foto, se muestra un **trozo de mapa de OpenStreetMap** con un marcador. Es un SVG con teselas, sin estilos en línea, por la CSP.
  - Un fallo al buscar la foto nunca impide guardar la mesa.
- **Privacidad:** en la app real, todas las peticiones a terceros (Nominatim, teselas, Wikidata/Commons, Google para enlaces cortos) las hace **el servidor**. El navegador no envía la IP del usuario a nadie y la CSP sigue siendo `'self'`. En la demo de Pages (sin servidor) van directas, y se avisa en la pantalla.

## D-016 · Demo en GitHub Pages (26 nov 2026)

- **Pedido por el responsable del proyecto:** ver la app en `https://verdux0.github.io/uce-app/`.
- **Qué es:** GitHub Pages solo sirve ficheros estáticos (prompt maestro §7.2), así que allí se publica un **modo demo**: la misma interfaz con un simulador de la API en el navegador (`client/src/lib/demo/backend.ts`) y **datos ficticios** en `localStorage`.
- **Cómo se ve:** se entra eligiendo una cuenta de ejemplo, sin contraseñas. Un aviso fijo dice «Demo con datos ficticios. No escribas datos reales».
- **Separación de la versión real:** la constante de compilación `__DEMO__` vale `false` en la compilación real, así que el simulador **no se incluye**. Se comprueba buscando `uce-demo-v1` en `client/dist`.
- **Publicación:** la hace `.github/workflows/pages.yml` en cada push a `main`.
- **Limitación:** el simulador no protege nada. Es una maqueta navegable, no la app de producción.

## D-015 · Fase 3: decisiones de diseño (26 nov 2026)

- **Quién registra:** cualquier asistente de una mesa **activa**, o quien tiene `tables.manage`. Así se cumple «cualquier participante puede registrar».
- **Búsqueda de personas:** quien está en la mesa ve el nombre y una pista enmascarada («tel. ···45», «a···@dominio»). Los datos completos exigen `people.view`, y cada consulta queda en `sensitive_access_log`.
- **Duplicados:** se avisa si coinciden el teléfono (solo dígitos) o el correo. La persona decide; **nunca se fusiona automáticamente**.
- **Consentimiento:** es obligatorio al crear una ficha, y se guardan la finalidad y la fecha (D-010).
- **Firmas:**
  - El contenido del formulario va en `signature_form_data`, cifrado con AES-256-GCM en la aplicación y con la clave en `SIGNATURES_KEY`.
  - Se rechazan DNI/NIE completos en cualquier campo de texto.
  - El interruptor `signatures_enabled` se comprueba en el servidor.
- **Deshacer:** el autor puede deshacer su registro mientras la mesa está activa; después, solo `tables.manage`. «Corregir» es deshacer y volver a registrar.
- **Ventas:** el comprador es anónimo, y `unit_price_cents` guarda el precio del momento. El total se puede editar (descuentos, redondeos).
- **Nuevo permiso:** `settings.manage`, para activar funciones. Lo tiene el rol «Administrador», y cada cambio se registra como `critical`.
- **Administración:** pasa de pestañas a un menú de secciones filtrado por permisos.

## D-014 · `.gitattributes` con LF (26 nov 2026)

Fin de línea LF para todo el repositorio, para que Windows y la CI (Linux) no generen diferencias falsas.

## D-013 · Confirmación de UCE sobre el consentimiento (26 nov 2026)

- **Confirma:** el responsable del proyecto (organizador de UCE).
- **Qué confirma:** los textos de consentimiento de UCE cubren las finalidades de firmas y afiliación.
- **Consecuencia:** cuando se construyan en la fase 3, los interruptores `signatures_enabled` y `affiliation_enabled` se podrán activar en producción. Seguirán existiendo, para poder desactivar esas funciones ante un incidente.
- **Se mantiene igual:** cifrado, tablas separadas, registro de accesos y minimización (nada de DNI completos ni copias de documentos).

## D-012 · Puerto por defecto 3100 (26 nov 2026)

En el equipo de desarrollo hay otra aplicación en el puerto 3000, así que el servidor usa el **3100** por defecto. Se cambia con la variable `PORT`.

## D-011 · Excepción a los 16 px en la barra inferior (26 nov 2026)

- Las etiquetas de la barra inferior del móvil van a 14 px. A 16 px no caben cinco etiquetas («Biblioteca») en una pantalla de 320 px.
- Siempre van con su icono, y la sección activa se marca también en negrita, no solo con color.
- El resto del texto de la app respeta el mínimo de 16 px.

## D-010 · Base jurídica y responsable (26 nov 2026)

- **Responsable del tratamiento**: Unificación Comunista de España (C/ Literato Azorín 13, 46004 Valencia), según https://uce.es/politica-privacidad/. El equipo de desarrollo trabaja por encargo de UCE.
- **Base jurídica**: la de la política de privacidad de UCE, es decir, el **consentimiento del interesado**. La app lo enlaza en el registro y en «Contáctanos».
- **Consecuencia técnica**: cuando en la fase 3 se cree una ficha de Persona o se registre una firma, se guardará la constancia del consentimiento (fecha, finalidad y quién lo registra).
- **Interruptores de firmas y afiliación**: se mantienen, porque lo exige el prompt maestro. Los activa un administrador cuando UCE confirme que los textos de consentimiento cubren esas finalidades.

## D-009 · Contáctanos (26 nov 2026)

Enlaces oficiales de uce.es: X (@ucespana), Facebook (UCEspana), Instagram (juventuduce), YouTube (De Verdad TV), el formulario y las sedes por provincia (https://uce.es/conocenos/#contacta), y la política de privacidad. Se enlazan en vez de copiarlos, para no tener que mantener los datos duplicados.

## D-008 · Lista de asistentes como permiso (26 nov 2026)

Ver quién asiste a una mesa necesita el permiso `tables.attendees.view`. Por defecto lo tienen los roles «Creador de mesas» y «Administrador». El resto de usuarios solo ve el contador (p. ej. 4/10).

## D-007 · Rol «Afiliado» (26 nov 2026)

El rol existe con los mismos permisos que «Usuario registrado». Sus funciones propias se definirán más adelante. Solo lo asigna un administrador.

## D-006 · Identidad visual (26 nov 2026)

- Paleta extraída de uce.es: ver la sección 8 de [`propuesta-tecnica.md`](propuesta-tecnica.md).
- El rojo `#C8102E` es el color de acción.
- **Poppins va autoalojada** (`@fontsource/poppins`), no se carga desde Google Fonts. Así el navegador no envía la IP del usuario a Google.

## D-005 · Pruebas sin dependencias extra (26 nov 2026)

- Servidor: el ejecutor de pruebas integrado de Node (`node --test`), contra un PostgreSQL real. La capacidad y la concurrencia solo se pueden probar de verdad con una base de datos real.
- Cliente: comprobación de tipos y build en CI.

## D-004 · Autenticación propia con sesiones en base de datos (26 nov 2026)

- **Sesiones**:
  - Cookie `httpOnly`, `SameSite=Lax` y `Secure` en producción, con un token aleatorio de 32 bytes.
  - En la base de datos solo se guarda su **hash SHA-256**, así que robar la base de datos no permite suplantar sesiones.
  - Permite listar y revocar sesiones.
- **Contraseñas**: `scrypt` de Node (N=2¹⁷, r=8, p=1, según OWASP). No hace falta ninguna dependencia nativa. Mínimo 10 caracteres.
- **Límite de intentos**: 5 fallos por cuenta o 20 por IP en 15 minutos. Se calcula a partir del registro de seguridad, así que funciona aunque se reinicie el servidor.
- **CSRF**: además de `SameSite`, toda petición que modifica algo exige la cabecera `X-Requested-With: uce-app` y un `Origin` válido. La API no tiene CORS habilitado.
- **Verificación de correo**: obligatoria para iniciar sesión.
- **Enlaces de verificación y recuperación**: de un solo uso y con caducidad (24 h y 1 h). Restablecer la contraseña cierra todas las sesiones.
- **Correo**: SMTP con `nodemailer`. En desarrollo, sin SMTP configurado, los enlaces se escriben en la consola del servidor.

## D-003 · TypeScript sin paso de compilación en el servidor (26 nov 2026)

- Node ≥ 22.18 ejecuta TypeScript directamente («type stripping»): el servidor arranca con `node src/index.ts`, sin `tsc` ni `tsx` en producción.
- Regla: solo sintaxis TypeScript «borrable» (nada de `enum` ni de propiedades en el constructor). Lo comprueba `erasableSyntaxOnly`.
- `tsc --noEmit` se usa solo para comprobar tipos en CI.

## D-002 · Acceso a datos con SQL directo (26 nov 2026)

- `pg` (node-postgres) con consultas SQL parametrizadas, sin ORM.
- Las migraciones son ficheros `.sql` numerados en `server/migrations/`, aplicados por un script de unas 40 líneas.
- **Motivo**: la lógica crítica (capacidad atómica, transacciones) se ve tal cual. Además es una dependencia menos y no hay que aprender un ORM.

## D-001 · Backend: Node + Express + PostgreSQL (26 nov 2026)

**Decidido por el responsable del proyecto**, en sustitución de la propuesta inicial de Supabase.

- **Monolito modular** en un solo repositorio con dos paquetes:
  - `client/`: React + Vite + TypeScript.
  - `server/`: Express 5 + TypeScript.
- **En producción**, Express sirve también el build del cliente: un solo proceso, un solo dominio, sin CORS.
- **PostgreSQL 17**: en desarrollo, con Docker (`docker-compose.yml`). En producción, en un servidor o servicio gestionado **alojado en la UE**, con contrato de encargado de tratamiento.
- **Permisos**: todos se comprueban en Express con el middleware `requirePermission('clave')`. La capacidad y la unicidad las garantiza PostgreSQL con restricciones, bloqueos de fila y transacciones.
