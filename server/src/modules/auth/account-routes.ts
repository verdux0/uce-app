import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.ts';
import { HttpError, notFound } from '../../http/errors.ts';
import { logSecurity } from '../security/log.ts';
import { hashPassword, verifyPassword } from './passwords.ts';
import { revokeUserSessions } from './sessions.ts';
import { displayName, newPassword } from './routes.ts';

/** "Mi cuenta": requiere sesión (se aplica requireAuth al montar el router). */
export const accountRouter = Router();

accountRouter.patch('/', async (req, res) => {
  const body = z.object({ displayName }).parse(req.body);
  await pool.query('UPDATE users SET display_name = $2, updated_at = now() WHERE id = $1', [req.user!.id, body.displayName]);
  res.json({ ok: true });
});

accountRouter.post('/password', async (req, res) => {
  const body = z.object({ currentPassword: z.string().min(1).max(128), newPassword }).parse(req.body);
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user!.id]);
  if (!(await verifyPassword(body.currentPassword, rows[0].password_hash))) {
    await logSecurity({ type: 'password_change_failed', severity: 'warning' }, req);
    throw new HttpError(400, 'invalid_password', 'La contraseña actual no es correcta.', {
      currentPassword: 'La contraseña actual no es correcta.',
    });
  }
  const hash = await hashPassword(body.newPassword);
  await withTransaction(async (db) => {
    await db.query('UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1', [req.user!.id, hash]);
    await revokeUserSessions(req.user!.id, req.user!.sessionId, db);
  });
  await logSecurity({ type: 'password_changed' }, req);
  res.json({ ok: true });
});

accountRouter.get('/sessions', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, created_at, last_seen_at, user_agent FROM sessions
      WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
      ORDER BY last_seen_at DESC`,
    [req.user!.id],
  );
  res.json({
    sessions: rows.map((s) => ({
      id: s.id,
      createdAt: s.created_at,
      lastSeenAt: s.last_seen_at,
      device: describeDevice(s.user_agent),
      current: s.id === req.user!.sessionId,
    })),
  });
});

accountRouter.delete('/sessions/:id', async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const { rowCount } = await pool.query(
    `UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
    [id, req.user!.id],
  );
  if (!rowCount) throw notFound();
  await logSecurity({ type: 'session_revoked', targetId: id }, req);
  res.json({ ok: true });
});

accountRouter.post('/sessions/revoke-others', async (req, res) => {
  await revokeUserSessions(req.user!.id, req.user!.sessionId);
  await logSecurity({ type: 'sessions_revoked_others' }, req);
  res.json({ ok: true });
});

/** Descripción legible y poco precisa del dispositivo (no guardamos huellas). */
function describeDevice(ua: string | null): string {
  if (!ua) return 'Dispositivo desconocido';
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone/iPad' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Otro sistema';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  return `${browser} en ${os}`;
}
