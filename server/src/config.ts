// Configuración leída del entorno. Falla al arrancar si falta algo imprescindible.
const env = process.env;
const nodeEnv = env.NODE_ENV ?? 'development';
const isProduction = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

function required(name: string, fallback?: string): string {
  const value = env[name] ?? fallback;
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

export const config = {
  nodeEnv,
  isProduction,
  isTest,
  port: Number(env.PORT ?? 3100),
  appUrl: required('APP_URL', isProduction ? undefined : 'http://localhost:5173'),
  databaseUrl: isTest ? required('TEST_DATABASE_URL') : required('DATABASE_URL'),
  smtp: {
    host: env.SMTP_HOST ?? '',
    port: Number(env.SMTP_PORT ?? 587),
    user: env.SMTP_USER ?? '',
    pass: env.SMTP_PASS ?? '',
    from: env.MAIL_FROM ?? 'UCE App <no-responder@example.org>',
  },
  session: {
    cookieName: 'uce_session',
    ttlDays: 14,
  },
  // scrypt (OWASP): N=2^17, r=8, p=1. En pruebas se reduce para que vayan rápidas.
  scrypt: isTest ? { N: 2 ** 12, r: 8, p: 1 } : { N: 2 ** 17, r: 8, p: 1 },
  rateLimit: { windowMinutes: 15, maxPerAccount: 5, maxPerIp: 20 },
};

/**
 * Clave AES-256 para cifrar el contenido de las firmas (32 bytes en base64).
 * Genera una con: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 * Fuera de producción se usa una clave fija de desarrollo (NUNCA para datos reales).
 */
export const signaturesKey: Buffer = (() => {
  const raw = env.SIGNATURES_KEY;
  if (raw) {
    const key = Buffer.from(raw, 'base64');
    if (key.length !== 32) throw new Error('SIGNATURES_KEY debe ser de 32 bytes en base64');
    return key;
  }
  if (isProduction) throw new Error('En producción hay que configurar SIGNATURES_KEY');
  return Buffer.alloc(32, 7); // clave de desarrollo
})();

if (isProduction && !config.smtp.host) {
  throw new Error('En producción hay que configurar SMTP_HOST para enviar correos');
}
