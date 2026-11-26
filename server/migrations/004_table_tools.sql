-- 004 · Fase 3: herramientas de la mesa (personas, firmas, ventas, propaganda) e interruptores de función.
-- Privacidad (prompt maestro §8): contacto, firmas y su contenido van en tablas separadas con permisos distintos.

-- Interruptores de función. Firmas y afiliación nacen apagadas (D-013: UCE puede activarlas).
CREATE TABLE feature_flags (
  key        text PRIMARY KEY,
  enabled    boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO feature_flags (key, enabled) VALUES ('signatures_enabled', false), ('affiliation_enabled', false);

INSERT INTO permissions (key, description) VALUES ('settings.manage', 'Activar o desactivar funciones de la app');
INSERT INTO role_permissions (role_id, permission_key)
  SELECT id, 'settings.manage' FROM roles WHERE key = 'admin';

-- ---------- Personas ----------
-- Solo se crea una ficha cuando alguien da sus datos para una finalidad concreta (con consentimiento).
CREATE TABLE people (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  phone           text CHECK (char_length(phone) <= 30),
  phone_digits    text GENERATED ALWAYS AS (NULLIF(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), '')) STORED,
  email           citext CHECK (char_length(email) <= 254),
  location        text CHECK (char_length(location) <= 120),
  consent_purpose text NOT NULL CHECK (char_length(consent_purpose) BETWEEN 1 AND 200),
  consent_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX people_name_idx ON people (lower(name));
CREATE INDEX people_phone_idx ON people (phone_digits) WHERE phone_digits IS NOT NULL;
CREATE INDEX people_email_idx ON people (email) WHERE email IS NOT NULL;

-- Persona registrada en una mesa (la "actividad").
CREATE TABLE table_people (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id   uuid NOT NULL REFERENCES activity_tables(id) ON DELETE CASCADE,
  person_id  uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (table_id, person_id)
);

-- ---------- Firmas ----------
CREATE TABLE signature_campaigns (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  description          text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  document_template_id uuid,  -- modelo documental de la biblioteca (fase 4)
  form_schema          jsonb NOT NULL DEFAULT '[]',
  status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  created_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE signature_records (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id       uuid NOT NULL REFERENCES signature_campaigns(id) ON DELETE RESTRICT,
  table_id          uuid REFERENCES activity_tables(id) ON DELETE SET NULL,
  person_id         uuid REFERENCES people(id) ON DELETE SET NULL,
  collection_method text NOT NULL CHECK (collection_method IN ('physical', 'digital')),
  signature_date    date NOT NULL DEFAULT current_date,
  review_status     text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'valid', 'rejected')),
  created_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX signature_records_table_idx ON signature_records (table_id);
CREATE INDEX signature_records_campaign_idx ON signature_records (campaign_id);

-- Contenido del formulario: separado y cifrado en la aplicación (AES-256-GCM).
CREATE TABLE signature_form_data (
  record_id  uuid PRIMARY KEY REFERENCES signature_records(id) ON DELETE CASCADE,
  iv         bytea NOT NULL,
  auth_tag   bytea NOT NULL,
  ciphertext bytea NOT NULL
);

-- ---------- Ventas ----------
CREATE TABLE products (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  category    text NOT NULL CHECK (category IN ('publications', 'souvenirs', 'electoral_packs')),
  subcategory text NOT NULL DEFAULT '' CHECK (char_length(subcategory) <= 60),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  price_cents integer NOT NULL CHECK (price_cents BETWEEN 0 AND 1000000),
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sales (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id     uuid REFERENCES activity_tables(id) ON DELETE SET NULL,
  person_id    uuid REFERENCES people(id) ON DELETE SET NULL,  -- anónimo por defecto
  total_cents  integer NOT NULL CHECK (total_cents BETWEEN 0 AND 10000000),
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sales_table_idx ON sales (table_id);

-- unit_price_cents: precio del momento, para que cambiar el catálogo no altere ventas pasadas.
CREATE TABLE sale_items (
  sale_id          uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id       uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  quantity         integer NOT NULL CHECK (quantity BETWEEN 1 AND 1000),
  unit_price_cents integer NOT NULL CHECK (unit_price_cents >= 0),
  PRIMARY KEY (sale_id, product_id)
);

-- ---------- Propaganda ----------
CREATE TABLE propaganda_records (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id      uuid REFERENCES activity_tables(id) ON DELETE SET NULL,
  material_type text NOT NULL CHECK (material_type IN ('stickers', 'flyers', 'posters', 'informative', 'other')),
  quantity      integer NOT NULL CHECK (quantity BETWEEN 1 AND 100000),
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX propaganda_records_table_idx ON propaganda_records (table_id);

-- Registro de accesos a datos sensibles (quién consulta o exporta personas y firmas).
CREATE TABLE sensitive_access_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  resource    text NOT NULL,   -- 'person' | 'signature' | 'people_list' …
  resource_id text,
  action      text NOT NULL,   -- 'view' | 'export' | 'update' | 'delete'
  created_at  timestamptz NOT NULL DEFAULT now()
);
