import type { Request } from 'express';
import { pool, type Db } from '../../db.ts';
import { denied, hasPermission } from '../../http/auth.ts';
import { conflict, forbidden, notFound } from '../../http/errors.ts';

export type FunctionKey = 'signatures' | 'contacts' | 'sales' | 'propaganda';

/** Sin «ver mesas» no se accede a nada de las mesas, tampoco a sus herramientas. */
export async function assertTablesAccess(req: Request) {
  if (hasPermission(req, 'tables.view') || hasPermission(req, 'tables.manage')) return;
  await denied(req, 'tables.view').catch(() => {});
  throw forbidden();
}

/**
 * Para registrar actividad (contacto, firma, venta, propaganda) en una mesa hace falta:
 * - el permiso de ver mesas,
 * - que la mesa esté ACTIVA y que el usuario ASISTA a ella (o tenga tables.manage),
 * - que la mesa tenga activada la función correspondiente (si se piden varias, basta una).
 * Devuelve la campaña asociada a la función de firmas (si la tiene).
 */
export async function assertCanRecord(req: Request, tableId: string, fn: FunctionKey | FunctionKey[], db: Db = pool) {
  await assertTablesAccess(req);
  const fns = Array.isArray(fn) ? fn : [fn];
  const { rows } = await db.query(
    `SELECT table_status(starts_at, ends_at, status_override) AS status,
            EXISTS (SELECT 1 FROM table_attendance a
                     WHERE a.table_id = t.id AND a.user_id = $2 AND a.cancelled_at IS NULL) AS attending,
            EXISTS (SELECT 1 FROM activity_table_functions f
                     WHERE f.table_id = t.id AND f.function_key = ANY($3)) AS has_function,
            (SELECT campaign_id FROM activity_table_functions f
              WHERE f.table_id = t.id AND f.function_key = 'signatures') AS campaign_id
       FROM activity_tables t WHERE t.id = $1`,
    [tableId, req.user!.id, fns],
  );
  const t = rows[0];
  if (!t) throw notFound('Esta mesa no existe o se ha borrado.');
  if (!t.attending && !hasPermission(req, 'tables.manage')) {
    await denied(req, 'table.record').catch(() => {});
    throw forbidden('Para registrar en esta mesa tienes que asistir a ella.');
  }
  if (!t.has_function) {
    throw conflict('function_disabled', 'Esta mesa no tiene activada esa función.');
  }
  if (t.status !== 'active') {
    throw conflict('table_not_active', 'Solo se puede registrar actividad mientras la mesa está activa.');
  }
  return { campaignId: t.campaign_id as string | null };
}

/**
 * Deshacer o corregir un registro: lo puede hacer su autor (o tables.manage) mientras la mesa siga activa.
 * `row` debe traer created_by y table_id.
 */
export async function assertCanUndo(req: Request, row: { created_by: string | null; table_id: string | null }) {
  await assertTablesAccess(req);
  const own = row.created_by === req.user!.id;
  if (!own && !hasPermission(req, 'tables.manage')) throw forbidden('Solo quien hizo el registro puede deshacerlo.');
  if (!row.table_id) throw conflict('table_not_active', 'La mesa ya no existe.');
  const { rows } = await pool.query(
    `SELECT table_status(starts_at, ends_at, status_override) AS status FROM activity_tables WHERE id = $1`,
    [row.table_id],
  );
  if (rows[0]?.status !== 'active' && !hasPermission(req, 'tables.manage')) {
    throw conflict('table_not_active', 'La mesa ya ha terminado: pide a un administrador que lo corrija.');
  }
}

/** Registra quién consulta, exporta o cambia datos sensibles (prompt maestro §8.6). */
export async function logSensitiveAccess(
  req: Request,
  resource: string,
  action: 'view' | 'export' | 'update' | 'delete',
  resourceId?: string,
  db: Db = pool,
) {
  await db.query(
    'INSERT INTO sensitive_access_log (actor_id, resource, resource_id, action) VALUES ($1, $2, $3, $4)',
    [req.user!.id, resource, resourceId ?? null, action],
  );
}
