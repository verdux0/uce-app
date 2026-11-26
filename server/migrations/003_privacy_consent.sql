-- 003 · Constancia del consentimiento a la política de privacidad de UCE al registrarse (D-010).
ALTER TABLE users ADD COLUMN privacy_accepted_at timestamptz;
