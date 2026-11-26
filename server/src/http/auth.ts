import type { Request, RequestHandler } from 'express';
import { pool } from '../db.ts';
import { config } from '../config.ts';
import { hashToken } from './crypto.ts';
import { forbidden, unauthorized } from './errors.ts';
import { logSecurity } from '../modules/security/log.ts';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  permissions: Set<string>;
  sessionId: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

/** Carga el usuario de la sesión (si la hay). No bloquea: eso lo hacen requireAuth/requirePermission. */
export const loadSession: RequestHandler = async (req, _res, next) => {
  try {
    const token = readCookie(req, config.session.cookieName);
    if (!token) return next();
    const { rows } = await pool.query(
      `SELECT s.id AS session_id, s.last_seen_at, u.id, u.email, u.display_name,
              COALESCE(array_agg(p.permission_key) FILTER (WHERE p.permission_key IS NOT NULL), '{}') AS permissions
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN user_effective_permissions p ON p.user_id = u.id
        WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
          AND u.account_status = 'active'
        GROUP BY s.id, u.id`,
      [hashToken(token)],
    );
    const row = rows[0];
    if (row) {
      req.user = {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        permissions: new Set(row.permissions),
        sessionId: row.session_id,
      };
      // Actualiza "visto por última vez" como mucho cada 5 minutos.
      if (Date.now() - new Date(row.last_seen_at).getTime() > 5 * 60_000) {
        pool.query('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [row.session_id]).catch(() => {});
      }
    }
    next();
  } catch (err) {
    next(err);
  }
};

export const requireAuth: RequestHandler = (req, _res, next) => {
  next(req.user ? undefined : unauthorized());
};

export const hasPermission = (req: Request, key: string) => req.user?.permissions.has(key) ?? false;

/** Exige al menos uno de los permisos indicados. Registra los accesos denegados. */
export function requirePermission(...keys: string[]): RequestHandler {
  return async (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (keys.some((k) => req.user!.permissions.has(k))) return next();
    await denied(req, keys.join('|')).catch(() => {});
    next(forbidden());
  };
}

export async function denied(req: Request, permission: string) {
  await logSecurity(
    {
      type: 'access_denied',
      severity: 'warning',
      description: `${req.method} ${req.baseUrl}${req.path}`,
      metadata: { permission },
    },
    req,
  );
}

/**
 * Protección CSRF: toda petición que modifica datos debe llevar la cabecera propia de la app
 * (un formulario de otra web no puede enviarla sin CORS, que no está habilitado) y, si el
 * navegador manda Origin, debe coincidir con la app.
 */
export const csrfProtection: RequestHandler = (req, _res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'uce-app') return next(forbidden('Petición no válida.'));
  const origin = req.get('origin');
  if (origin) {
    const allowed = new Set([new URL(config.appUrl).origin, `${req.protocol}://${req.get('host')}`]);
    if (!allowed.has(origin)) return next(forbidden('Petición no válida.'));
  }
  next();
};
