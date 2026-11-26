# Registro de cambios

## [0.3.0] · 2026-11-26

### Añadido

- **Ubicación de mesas:**
  - Se puede pegar un enlace de Google Maps, también los cortos de «Compartir».
  - Buscador de zonas por nombre (OpenStreetMap) que rellena la zona y la dirección.
  - Coordenadas a mano.
  - Botón «Abrir en Google Maps».
- **Imagen de referencia** en la tarjeta y la ficha de cada mesa: foto del lugar de Wikimedia Commons, con crédito, o un trozo de mapa de OpenStreetMap con marcador.
- **Campañas de firmas como eventos:** fechas de inicio y fin, estado «En curso» o «Próximamente», y sección propia en el inicio.
- **Portada de campaña:** se reduce y se limpia de metadatos (GPS) en el navegador, y el servidor comprueba el tipo real.
- Todo lo anterior también en la demo de GitHub Pages.

### Seguridad

- Las peticiones a terceros pasan por el servidor (sin IP del usuario a terceros).
- Protección SSRF al resolver enlaces cortos.

## [0.2.0] · 2026-11-26

Fase 3: herramientas de la mesa.

### Añadido

- **Persona:**
  - Buscador con datos enmascarados y alta con consentimiento obligatorio.
  - Aviso de posibles duplicados (nunca se fusiona solo).
  - Ficha con los derechos RGPD: exportar, corregir y borrar.
- **Firma:**
  - Campañas con su propio formulario.
  - Contenido cifrado (AES-256-GCM) en tabla aparte, con rechazo de DNI/NIE completos.
  - Revisión de firmas y registro de cada consulta.
- **Venta:** catálogo por categorías, cantidades con +/−, total calculado y editable, precio histórico por línea.
- **Propaganda:** material y cantidad, sin identificar a quién se entrega.
- **Resumen e historial:** cada mesa muestra participantes, personas, firmas, ventas, unidades, ingresos, material y duración.
- **Deshacer** en el aviso tras cada registro.
- **Ajustes:** interruptores de firmas y afiliación, comprobados en el servidor (D-013).
- **Administración** reorganizada en secciones: usuarios, roles, personas, firmas, campañas, catálogo y ajustes.
- **Demo para GitHub Pages:** datos ficticios en el navegador y publicación automática (D-016).

## [0.1.0] · 2026-11-26

Primera versión del MVP (fases 0–2).

### Añadido

- **Base**:
  - Monorepo con `client/` (React + Vite + TS) y `server/` (Express 5 + TS) sobre PostgreSQL.
  - Docker para el desarrollo y CI en GitHub Actions.
- **Cuentas**:
  - Registro con consentimiento a la política de privacidad de UCE y verificación de correo.
  - Inicio y cierre de sesión, recuperación de contraseña.
  - Mi cuenta: nombre, contraseña y sesiones abiertas.
- **Permisos**:
  - 18 permisos y 5 roles iniciales, roles editables y permisos sueltos.
  - Activación y desactivación de cuentas.
  - Lista de asistentes protegida por `tables.attendees.view`.
- **Seguridad**:
  - Registro de seguridad y límite de intentos.
  - Protección CSRF, CSP estricta y contraseñas con scrypt.
- **Mesas**:
  - Crear, editar, finalizar, borrar y forzar el estado (admin).
  - Estados calculados por fecha.
  - **Asistir en un toque**, con capacidad garantizada en el servidor, cancelación y «Deshacer».
  - Pantalla de trabajo con las 4 herramientas (activas en la fase 3).
  - Historial y resumen agregado.
- **Interfaz**:
  - Paleta y tipografía de uce.es, comprobadas con AA.
  - Barra inferior en móvil y menú lateral en escritorio.
  - Inicio, Contáctanos con los canales oficiales, y Eventos y Biblioteca como «Próximamente».
