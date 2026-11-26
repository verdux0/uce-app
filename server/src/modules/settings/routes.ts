import { Router } from 'express';
import { z } from 'zod';
import { pool, type Db } from '../../db.ts';
import { requirePermission } from '../../http/auth.ts';
import { HttpError, notFound } from '../../http/errors.ts';
import { logSecurity } from '../security/log.ts';

export type FlagKey = 'signatures_enabled' | 'affiliation_enabled';

export async function isEnabled(key: FlagKey, db: Db = pool): Promise<boolean> {
  const { rows } = await db.query('SELECT enabled FROM feature_flags WHERE key = $1', [key]);
  return rows[0]?.enabled === true;
}

/** Lanza 403 si la función está desactivada (la comprobación vive en el servidor, no solo en la UI). */
export async function assertEnabled(key: FlagKey, db: Db = pool) {
  if (!(await isEnabled(key, db))) {
    throw new HttpError(403, 'feature_disabled', 'Esta función está desactivada. Habla con un administrador.');
  }
}

export const settingsRouter = Router();

settingsRouter.get('/flags', async (_req, res) => {
  const { rows } = await pool.query('SELECT key, enabled, updated_at FROM feature_flags ORDER BY key');
  res.json({ flags: Object.fromEntries(rows.map((r) => [r.key, r.enabled])) });
});

settingsRouter.put('/flags/:key', requirePermission('settings.manage'), async (req, res) => {
  const key = z.enum(['signatures_enabled', 'affiliation_enabled']).parse(req.params.key);
  const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
  const { rowCount } = await pool.query(
    'UPDATE feature_flags SET enabled = $2, updated_by = $3, updated_at = now() WHERE key = $1',
    [key, enabled, req.user!.id],
  );
  if (!rowCount) throw notFound();
  await logSecurity({ type: 'feature_flag_changed', severity: 'critical', targetId: key, metadata: { enabled } }, req);
  res.json({ ok: true });
});
