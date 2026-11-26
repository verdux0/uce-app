import { Router, type Request } from 'express';
import { z } from 'zod';
import { config } from '../../config.ts';
import { pool, withTransaction } from '../../db.ts';
import { hashIdentifier, hashToken, newToken } from '../../http/crypto.ts';
import { badRequest, HttpError } from '../../http/errors.ts';
import { clientIp, logSecurity } from '../security/log.ts';
import { getDummyHash, hashPassword, verifyPassword } from './passwords.ts';
import { sendMail } from './mailer.ts';
import { clearSessionCookie, createSession, revokeUserSessions } from './sessions.ts';

export const email = z.string().trim().toLowerCase().max(254).email('Escribe un correo válido.');
export const newPassword = z
  .string()
  .min(10, 'La contraseña debe tener al menos 10 caracteres.')
  .max(128, 'La contraseña es demasiado larga.');
export const displayName = z.string().trim().min(1, 'Escribe tu nombre.').max(80, 'Máximo 80 caracteres.');
const token = z.string().min(20).max(100);

const TOKEN_HOURS = { verify_email: 24, reset_password: 1 } as const;
type TokenPurpose = keyof typeof TOKEN_HOURS;

const tooManyAttempts = () =>
  new HttpError(429, 'rate_limited', `Demasiados intentos. Espera ${config.rateLimit.windowMinutes} minutos y vuelve a probar.`);

/** Cuenta eventos recientes del registro de seguridad para limitar intentos (sobrevive a reinicios). */
async function recentEvents(type: string, by: { account?: string; ip?: string | null }): Promise<number> {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n FROM security_log
      WHERE event_type = $1 AND created_at > now() - make_interval(mins => $2)
        AND ($3::text IS NULL OR metadata->>'account' = $3)
        AND ($4::inet IS NULL OR ip = $4::inet)`,
    [type, config.rateLimit.windowMinutes, by.account ?? null, by.ip ?? null],
  );
  return rows[0].n;
}

async function checkIpLimit(req: Request, type: string) {
  if ((await recentEvents(type, { ip: clientIp(req) })) >= config.rateLimit.maxPerIp) {
    await logSecurity({ type: 'rate_limited', severity: 'warning', metadata: { action: type } }, req);
    throw tooManyAttempts();
  }
}

async function issueEmailToken(userId: string, purpose: TokenPurpose): Promise<string> {
  const t = newToken();
  await pool.query(
    `UPDATE email_tokens SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`,
    [userId, purpose],
  );
  await pool.query(
    `INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(hours => $4))`,
    [userId, purpose, hashToken(t), TOKEN_HOURS[purpose]],
  );
  return t;
}

/** Marca el token como usado y devuelve su usuario, o lanza error si no vale. */
async function consumeEmailToken(raw: string, purpose: TokenPurpose): Promise<string> {
  const { rows } = await pool.query(
    `UPDATE email_tokens SET used_at = now()
      WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()
      RETURNING user_id`,
    [hashToken(raw), purpose],
  );
  if (!rows[0]) throw badRequest('El enlace no es válido o ha caducado. Pide uno nuevo.');
  return rows[0].user_id;
}

async function sendVerification(userId: string, to: string) {
  const t = await issueEmailToken(userId, 'verify_email');
  await sendMail(
    to,
    'Confirma tu correo en UCE App',
    `Hola:\n\nPara activar tu cuenta abre este enlace (caduca en 24 horas):\n${config.appUrl}/verificar?token=${t}\n\nSi no has creado una cuenta, ignora este mensaje.`,
  );
}

export const authRouter = Router();

authRouter.get('/me', (req, res) => {
  const u = req.user;
  res.json({
    user: u ? { id: u.id, email: u.email, displayName: u.displayName, permissions: [...u.permissions].sort() } : null,
  });
});

authRouter.post('/register', async (req, res) => {
  const body = z
    .object({
      email,
      password: newPassword,
      displayName,
      acceptPrivacy: z.literal(true, { error: 'Tienes que aceptar la política de privacidad para crear la cuenta.' }),
    })
    .parse(req.body);
  await checkIpLimit(req, 'register');
  const passwordHash = await hashPassword(body.password);

  const created = await withTransaction(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO users (email, password_hash, display_name, privacy_accepted_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (email) DO NOTHING RETURNING id`,
      [body.email, passwordHash, body.displayName],
    );
    if (!rows[0]) return null;
    await db.query(
      `INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE is_default`,
      [rows[0].id],
    );
    return rows[0].id as string;
  });

  await logSecurity({ type: 'register', actorId: created, metadata: { existing: !created } }, req);
  if (created) {
    await sendVerification(created, body.email);
  } else {
    // No revelamos si el correo ya existe: se avisa al titular por correo.
    await sendMail(
      body.email,
      'Ya tienes cuenta en UCE App',
      `Hola:\n\nAlguien ha intentado registrarse con este correo, pero ya tienes cuenta.\nSi has olvidado la contraseña: ${config.appUrl}/recuperar\n`,
    );
  }
  res.status(201).json({ ok: true });
});

authRouter.post('/verify-email', async (req, res) => {
  const body = z.object({ token }).parse(req.body);
  const userId = await consumeEmailToken(body.token, 'verify_email');
  await pool.query(
    `UPDATE users SET email_verified_at = now(), updated_at = now(),
            account_status = CASE WHEN account_status = 'pending' THEN 'active' ELSE account_status END
      WHERE id = $1`,
    [userId],
  );
  await logSecurity({ type: 'email_verified', actorId: userId }, req);
  res.json({ ok: true });
});

authRouter.post('/resend-verification', async (req, res) => {
  const body = z.object({ email }).parse(req.body);
  await checkIpLimit(req, 'verification_resent');
  const { rows } = await pool.query(
    `SELECT id FROM users WHERE email = $1 AND account_status = 'pending'`,
    [body.email],
  );
  await logSecurity({ type: 'verification_resent', actorId: rows[0]?.id ?? null }, req);
  if (rows[0]) await sendVerification(rows[0].id, body.email);
  res.json({ ok: true });
});

authRouter.post('/login', async (req, res) => {
  const body = z.object({ email, password: z.string().min(1, 'Escribe tu contraseña.').max(128) }).parse(req.body);
  const account = hashIdentifier(body.email);
  const ip = clientIp(req);

  if (
    (await recentEvents('login_failed', { account })) >= config.rateLimit.maxPerAccount ||
    (await recentEvents('login_failed', { ip })) >= config.rateLimit.maxPerIp
  ) {
    await logSecurity({ type: 'rate_limited', severity: 'warning', metadata: { action: 'login', account } }, req);
    throw tooManyAttempts();
  }

  const { rows } = await pool.query(
    `SELECT id, password_hash, account_status FROM users WHERE email = $1`,
    [body.email],
  );
  const user = rows[0];
  const ok = await verifyPassword(body.password, user?.password_hash ?? (await getDummyHash()));

  if (!user || !ok) {
    const failures = (await recentEvents('login_failed', { account })) + 1;
    await logSecurity(
      {
        type: 'login_failed',
        severity: failures >= config.rateLimit.maxPerAccount ? 'critical' : 'warning',
        actorId: user?.id ?? null,
        metadata: { account },
      },
      req,
    );
    throw new HttpError(401, 'invalid_credentials', 'Correo o contraseña incorrectos.');
  }
  if (user.account_status === 'pending') {
    throw new HttpError(403, 'email_not_verified', 'Antes de entrar, confirma tu correo con el enlace que te enviamos.');
  }
  if (user.account_status === 'disabled') {
    await logSecurity({ type: 'login_disabled_account', severity: 'warning', actorId: user.id }, req);
    throw new HttpError(403, 'account_disabled', 'Tu cuenta está desactivada. Habla con un administrador.');
  }

  await createSession(req, res, user.id);
  await logSecurity({ type: 'login_success', actorId: user.id }, req);
  res.json({ ok: true });
});

authRouter.post('/logout', async (req, res) => {
  if (req.user) {
    await pool.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [req.user.sessionId]);
    await logSecurity({ type: 'logout' }, req);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.post('/forgot-password', async (req, res) => {
  const body = z.object({ email }).parse(req.body);
  await checkIpLimit(req, 'password_reset_requested');
  const { rows } = await pool.query(
    `SELECT id FROM users WHERE email = $1 AND account_status <> 'disabled'`,
    [body.email],
  );
  await logSecurity({ type: 'password_reset_requested', actorId: rows[0]?.id ?? null }, req);
  if (rows[0]) {
    const t = await issueEmailToken(rows[0].id, 'reset_password');
    await sendMail(
      body.email,
      'Cambia tu contraseña de UCE App',
      `Hola:\n\nPara elegir una contraseña nueva abre este enlace (caduca en 1 hora):\n${config.appUrl}/restablecer?token=${t}\n\nSi no lo has pedido tú, ignora este mensaje: tu contraseña no cambia.`,
    );
  }
  // Misma respuesta exista o no la cuenta.
  res.json({ ok: true });
});

authRouter.post('/reset-password', async (req, res) => {
  const body = z.object({ token, password: newPassword }).parse(req.body);
  const userId = await consumeEmailToken(body.token, 'reset_password');
  const passwordHash = await hashPassword(body.password);
  await withTransaction(async (db) => {
    // Quien recibe el enlace demuestra controlar el correo: si estaba pendiente, queda verificado.
    await db.query(
      `UPDATE users SET password_hash = $2, updated_at = now(),
              email_verified_at = COALESCE(email_verified_at, now()),
              account_status = CASE WHEN account_status = 'pending' THEN 'active' ELSE account_status END
        WHERE id = $1`,
      [userId, passwordHash],
    );
    await revokeUserSessions(userId, undefined, db);
  });
  await logSecurity({ type: 'password_reset', actorId: userId }, req);
  clearSessionCookie(res);
  res.json({ ok: true });
});
