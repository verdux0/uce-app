-- 005 · Ubicación de mesas (enlace de Google Maps, lugar buscado, imagen de referencia)
--       y campañas de firmas con fechas y portada.

ALTER TABLE activity_tables
  ADD COLUMN maps_url       text CHECK (char_length(maps_url) <= 1000),
  -- Lugar de Wikidata del resultado de búsqueda (p. ej. Q1047373): sirve para buscar su foto.
  ADD COLUMN place_wikidata text CHECK (place_wikidata ~ '^Q[0-9]{1,12}$');

-- Imagen de referencia de la mesa (foto de Wikimedia Commons del lugar).
-- Se descarga en el servidor y se sirve desde aquí: el navegador no contacta con terceros.
CREATE TABLE table_images (
  table_id     uuid PRIMARY KEY REFERENCES activity_tables(id) ON DELETE CASCADE,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  bytes        bytea NOT NULL,
  credit_url   text NOT NULL,  -- página del archivo en Commons (autoría y licencia)
  fetched_at   timestamptz NOT NULL DEFAULT now()
);

-- Las campañas de firmas son eventos con fechas: aparecen en el inicio (las más próximas primero).
ALTER TABLE signature_campaigns
  ADD COLUMN starts_on date,
  ADD COLUMN ends_on   date,
  ADD CONSTRAINT campaign_dates CHECK (ends_on IS NULL OR starts_on IS NULL OR ends_on >= starts_on);

CREATE TABLE campaign_covers (
  campaign_id  uuid PRIMARY KEY REFERENCES signature_campaigns(id) ON DELETE CASCADE,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  bytes        bytea NOT NULL,
  updated_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
