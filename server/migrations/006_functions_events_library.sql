-- 006 · Funciones de mesa, objetivo de campaña, eventos, biblioteca y consulta de datos.
-- Ver docs/modelo-datos.md y docs/decisiones.md (D-019).

-- ---------- Permisos ----------
-- La sección Mesas solo la ven militantes o quien tenga el permiso: el rol por defecto deja de tenerlo.
DELETE FROM role_permissions
 WHERE permission_key = 'tables.view' AND role_id = (SELECT id FROM roles WHERE key = 'registered');
UPDATE roles SET description = 'Ver información, eventos y biblioteca; gestionar su cuenta' WHERE key = 'registered';
UPDATE roles SET name = 'Militante',
                 description = 'Ver mesas, asistir y registrar actividad. Lo asigna un administrador'
 WHERE key = 'affiliate';

UPDATE permissions SET description = 'Ver mesas: sección Mesas, asistir y registrar' WHERE key = 'tables.view';
UPDATE permissions SET description = 'Editar y finalizar las mesas que organiza (incluidas sus funciones)' WHERE key = 'tables.edit';

INSERT INTO permissions (key, description) VALUES ('data.explore', 'Consultar la base de datos (panel de datos)');
INSERT INTO role_permissions (role_id, permission_key) SELECT id, 'data.explore' FROM roles WHERE key = 'admin';

-- ---------- Campañas: objetivo de firmas ----------
ALTER TABLE signature_campaigns ADD COLUMN goal integer CHECK (goal BETWEEN 1 AND 10000000);

-- ---------- Funciones de la mesa ----------
-- Catálogo ampliable: una función nueva es una fila aquí (más su herramienta en la app).
CREATE TABLE table_function_types (
  key               text PRIMARY KEY CHECK (key ~ '^[a-z_]+$'),
  name              text NOT NULL,
  description       text NOT NULL DEFAULT '',
  requires_campaign boolean NOT NULL DEFAULT false,
  sort_order        integer NOT NULL DEFAULT 0,
  active            boolean NOT NULL DEFAULT true
);
INSERT INTO table_function_types (key, name, description, requires_campaign, sort_order) VALUES
  ('signatures', 'Recoger firmas',      'Firmas para una campaña (obligatorio elegirla)', true,  1),
  ('contacts',   'Recoger contactos',   'Datos de contacto con consentimiento',            false, 2),
  ('sales',      'Vender periódicos',   'Periódicos y resto del catálogo',                 false, 3),
  ('propaganda', 'Repartir propaganda', 'Material repartido (sin datos personales)',       false, 4);

-- Funciones activas de cada mesa. campaign_id: solo para las que lo exigen (firmas).
-- config: ajustes propios de futuras funciones, sin tocar el esquema.
CREATE TABLE activity_table_functions (
  table_id     uuid NOT NULL REFERENCES activity_tables(id) ON DELETE CASCADE,
  function_key text NOT NULL REFERENCES table_function_types(key) ON DELETE RESTRICT,
  campaign_id  uuid REFERENCES signature_campaigns(id) ON DELETE RESTRICT,
  config       jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (table_id, function_key)
);
CREATE INDEX activity_table_functions_campaign_idx ON activity_table_functions (campaign_id) WHERE campaign_id IS NOT NULL;

-- La regla «firmas exige campaña» la garantiza la base de datos, no solo la API.
CREATE FUNCTION check_table_function() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.campaign_id IS NULL
     AND (SELECT requires_campaign FROM table_function_types WHERE key = NEW.function_key) THEN
    RAISE EXCEPTION 'La función % necesita una campaña', NEW.function_key USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER activity_table_functions_check
  BEFORE INSERT OR UPDATE ON activity_table_functions
  FOR EACH ROW EXECUTE FUNCTION check_table_function();

-- Mesas existentes: conservan las herramientas que ya tenían (contactos, venta y propaganda)
-- y firmas con la campaña de su última firma, si recogieron alguna.
INSERT INTO activity_table_functions (table_id, function_key)
  SELECT t.id, f.key FROM activity_tables t CROSS JOIN (VALUES ('contacts'), ('sales'), ('propaganda')) AS f(key);
INSERT INTO activity_table_functions (table_id, function_key, campaign_id)
  SELECT DISTINCT ON (table_id) table_id, 'signatures', campaign_id
    FROM signature_records WHERE table_id IS NOT NULL
   ORDER BY table_id, created_at DESC;

-- Índices para el panel de datos (filtros por mesa, usuario y fecha).
CREATE INDEX signature_records_created_idx ON signature_records (created_at DESC);
CREATE INDEX table_people_table_idx ON table_people (table_id);
CREATE INDEX sales_created_idx ON sales (created_at DESC);

-- ---------- Eventos ----------
-- Mesas y campañas de firmas también aparecen en Eventos, pero viven en sus propias tablas.
CREATE TABLE event_categories (
  key        text PRIMARY KEY CHECK (key ~ '^[a-z_]+$'),
  name       text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0
);
INSERT INTO event_categories (key, name, sort_order) VALUES
  ('assembly',     'Asambleas',      1),
  ('talk',         'Charlas',        2),
  ('mobilization', 'Movilizaciones', 3),
  ('training',     'Formación',      4),
  ('other',        'Otros',          9);

CREATE TABLE events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  category    text NOT NULL REFERENCES event_categories(key) ON DELETE RESTRICT,
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz,
  place       text NOT NULL DEFAULT '' CHECK (char_length(place) <= 250),
  maps_url    text CHECK (char_length(maps_url) <= 1000),
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX events_starts_idx ON events (starts_at);

-- ---------- Biblioteca ----------
CREATE TABLE documents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  category    text NOT NULL CHECK (category IN ('publications', 'posters', 'templates', 'graphics', 'training', 'other')),
  url         text CHECK (url ~ '^https?://' AND char_length(url) <= 1000),
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX documents_category_idx ON documents (category, lower(title));

-- Fichero adjunto (PDF o imagen), en la base de datos como las portadas (D-018).
CREATE TABLE document_files (
  document_id  uuid PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  file_name    text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 200),
  content_type text NOT NULL CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes   integer NOT NULL,
  bytes        bytea NOT NULL,
  updated_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Los modelos documentales de las campañas apuntan ya a la biblioteca.
UPDATE signature_campaigns SET document_template_id = NULL
 WHERE document_template_id IS NOT NULL AND document_template_id NOT IN (SELECT id FROM documents);
ALTER TABLE signature_campaigns
  ADD CONSTRAINT signature_campaigns_document_fk FOREIGN KEY (document_template_id) REFERENCES documents(id) ON DELETE SET NULL;
