-- 001 · Base: usuarios, sesiones, tokens de correo, roles y permisos, registro de seguridad.
-- Ver docs/modelo-datos.md

CREATE EXTENSION IF NOT EXISTS citext;

-- Usuarios (cuentas que inician sesión). No confundir con Personas (fase 3).
CREATE TABLE users (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email            citext NOT NULL UNIQUE,
  password_hash    text NOT NULL,
  display_name     text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  account_status   text NOT NULL DEFAULT 'pending'
                   CHECK (account_status IN ('pending', 'active', 'disabled')),
  email_verified_at timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- Sesiones: solo se guarda el hash del token.
CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   bytea NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  ip           inet,
  user_agent   text
);
CREATE INDEX sessions_user_idx ON sessions (user_id) WHERE revoked_at IS NULL;

-- Tokens de un solo uso: verificación de correo y recuperación de contraseña.
CREATE TABLE email_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    text NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Permisos: la unidad. Roles: conjuntos editables de permisos.
CREATE TABLE permissions (
  key         text PRIMARY KEY CHECK (key ~ '^[a-z]+(\.[a-z]+)+$'),
  description text NOT NULL
);

CREATE TABLE roles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key         text NOT NULL UNIQUE CHECK (key ~ '^[a-z_]+$'),
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  is_default  boolean NOT NULL DEFAULT false,  -- se asigna al registrarse
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE role_permissions (
  role_id        uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_key)
);

CREATE TABLE user_roles (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id    uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);

-- Permisos sueltos asignados directamente a un usuario.
CREATE TABLE user_permissions (
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  granted_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  granted_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission_key)
);

-- Permisos efectivos de un usuario (roles + sueltos).
CREATE VIEW user_effective_permissions AS
  SELECT ur.user_id, rp.permission_key
    FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id
  UNION
  SELECT user_id, permission_key FROM user_permissions;

-- Registro de seguridad: qué, cuándo y quién. Sin contraseñas, tokens ni datos innecesarios.
CREATE TABLE security_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_type  text NOT NULL,
  severity    text NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  target_id   text,
  ip          inet,
  description text NOT NULL DEFAULT '',
  metadata    jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX security_log_created_idx ON security_log (created_at DESC);
CREATE INDEX security_log_type_idx ON security_log (event_type, created_at DESC);

-- Datos iniciales: permisos
INSERT INTO permissions (key, description) VALUES
  ('users.view',            'Ver usuarios'),
  ('users.manage',          'Gestionar usuarios, roles y permisos'),
  ('tables.view',           'Ver mesas'),
  ('tables.create',         'Crear mesas'),
  ('tables.edit',           'Editar y finalizar las mesas que organiza'),
  ('tables.delete',         'Borrar las mesas que organiza'),
  ('tables.manage',         'Gestionar cualquier mesa y forzar su estado'),
  ('tables.attendees.view', 'Ver la lista de asistentes de una mesa'),
  ('people.view',           'Ver personas'),
  ('people.manage',         'Gestionar personas'),
  ('signatures.view',       'Ver firmas'),
  ('signatures.manage',     'Gestionar firmas'),
  ('sales.manage',          'Gestionar catálogo y ventas'),
  ('events.create',         'Crear eventos'),
  ('events.edit',           'Editar eventos'),
  ('documents.manage',      'Gestionar la biblioteca'),
  ('security.view',         'Ver registros y alertas de seguridad'),
  ('security.manage',       'Acciones de protección');

-- Datos iniciales: roles
INSERT INTO roles (key, name, description, is_default) VALUES
  ('registered',     'Usuario registrado', 'Ver información, eventos y mesas; asistir a mesas', true),
  ('affiliate',      'Afiliado',           'Funciones de afiliado (por definir). Lo asigna un administrador', false),
  ('table_creator',  'Creador de mesas',   'Crear y gestionar sus mesas', false),
  ('admin',          'Administrador',      'Usuarios, roles, contenidos, mesas y eventos', false),
  ('security_admin', 'Admin. de seguridad','Registros, alertas, incidentes y acciones de protección', false);

INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r JOIN permissions p ON
  (r.key IN ('registered', 'affiliate') AND p.key IN ('tables.view'))
  OR (r.key = 'table_creator' AND p.key IN ('tables.view', 'tables.create', 'tables.edit', 'tables.delete', 'tables.attendees.view'))
  OR (r.key = 'admin' AND p.key NOT LIKE 'security.%')
  OR (r.key = 'security_admin' AND p.key IN ('security.view', 'security.manage', 'users.view', 'tables.view'));
