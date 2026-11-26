-- 002 · Mesas y asistencia.
-- La tabla se llama "activity_tables" para no chocar con la palabra reservada TABLE ni confundir.

CREATE TABLE activity_tables (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  organizer_id    uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  description     text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  zone            text NOT NULL DEFAULT '' CHECK (char_length(zone) <= 120),
  address         text NOT NULL DEFAULT '' CHECK (char_length(address) <= 250),
  lat             double precision CHECK (lat BETWEEN -90 AND 90),
  lng             double precision CHECK (lng BETWEEN -180 AND 180),
  starts_at       timestamptz NOT NULL,
  ends_at         timestamptz NOT NULL,
  max_attendees   integer NOT NULL CHECK (max_attendees BETWEEN 1 AND 1000),
  status_override text CHECK (status_override IN ('upcoming', 'active', 'finished')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK ((lat IS NULL) = (lng IS NULL))
);
CREATE INDEX activity_tables_starts_idx ON activity_tables (starts_at);

-- Estado calculado: el override (solo admin, registrado) manda; si no, según las fechas.
CREATE FUNCTION table_status(starts_at timestamptz, ends_at timestamptz, override text)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN override IS NOT NULL THEN override
    WHEN now() < starts_at THEN 'upcoming'
    WHEN now() < ends_at   THEN 'active'
    ELSE 'finished'
  END
$$;

-- Asistencia: una fila por (mesa, usuario). Cancelar marca cancelled_at; volver a asistir la reactiva.
CREATE TABLE table_attendance (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id     uuid NOT NULL REFERENCES activity_tables(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attended_at  timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  UNIQUE (table_id, user_id)
);
CREATE INDEX table_attendance_active_idx ON table_attendance (table_id) WHERE cancelled_at IS NULL;
CREATE INDEX table_attendance_user_idx ON table_attendance (user_id) WHERE cancelled_at IS NULL;
