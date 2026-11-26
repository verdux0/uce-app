import type { Request, Response } from 'express';
import { config } from '../../config.ts';
import { pool, type Db } from '../../db.ts';
import { hashToken, newToken } from '../../http/crypto.ts';
import { clientIp } from '../security/log.ts';

export async function createSession(req: Request, res: Response, userId: string): Promise<void> {
  const token = newToken();
  const maxAgeMs = config.session.ttlDays * 24 * 60 * 60 * 1000;
  await pool.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at, ip, user_agent)
     VALUES ($1, $2, now() + make_interval(days => $3), $4, $5)`,
    [userId, hashToken(token), config.session.ttlDays, clientIp(req), (req.get('user-agent') ?? '').slice(0, 300)],
  );
  res.cookie(config.session.cookieName, token, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'lax',
    maxAge: maxAgeMs,
    path: '/',
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(config.session.cookieName, { path: '/' });
}

/** Revoca todas las sesiones de un usuario, salvo opcionalmente una. */
export async function revokeUserSessions(userId: string, exceptSessionId?: string, db: Db = pool) {
  await db.query(
    `UPDATE sessions SET revoked_at = now()
      WHERE user_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR id <> $2::uuid)`,
    [userId, exceptSessionId ?? null],
  );
}
