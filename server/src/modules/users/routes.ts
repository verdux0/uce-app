import { Router, type Request } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.ts';
import { hasPermission, requirePermission } from '../../http/auth.ts';
import { badRequest, forbidden, notFound } from '../../http/errors.ts';
import { revokeUserSessions } from '../auth/sessions.ts';
import { logSecurity } from '../security/log.ts';

export const usersRouter = Router();

const uuid = z.uuid();

/** Solo quien tiene security.manage puede repartir (o quitar) permisos de seguridad. */
export function assertCanGrant(req: Request, changedPermissionKeys: string[]) {
  if (changedPermissionKeys.some((k) => k.startsWith('security.')) && !hasPermission(req, 'security.manage')) {
    throw forbidden('Solo un administrador de seguridad puede asignar permisos de seguridad.');
  }
}

function assertNotSelf(req: Request, userId: string) {
  if (userId === req.user!.id) {
    throw forbidden('No puedes cambiar tu propia cuenta desde aquí. Pide a otro administrador que lo haga.');
  }
}

const diff = (a: string[], b: string[]) => [...a.filter((x) => !b.includes(x)), ...b.filter((x) => !a.includes(x))];

usersRouter.get('/', requirePermission('users.view'), async (req, res) => {
  const q = z.string().trim().max(100).optional().parse(req.query.q);
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.display_name, u.account_status, u.created_at,
            COALESCE(array_agg(r.name ORDER BY r.name) FILTER (WHERE r.id IS NOT NULL), '{}') AS roles
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
      WHERE $1::text IS NULL OR u.display_name ILIKE '%' || $1 || '%' OR u.email ILIKE '%' || $1 || '%'
      GROUP BY u.id
      ORDER BY u.display_name
      LIMIT 200`,
    [q || null],
  );
  res.json({
    users: rows.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.display_name,
      status: u.account_status,
      roles: u.roles,
      createdAt: u.created_at,
    })),
  });
});

usersRouter.get('/:id', requirePermission('users.view'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { rows } = await pool.query(
    `SELECT id, email, display_name, account_status, created_at, email_verified_at FROM users WHERE id = $1`,
    [id],
  );
  if (!rows[0]) throw notFound('Este usuario no existe.');
  const [roles, perms] = await Promise.all([
    pool.query('SELECT role_id FROM user_roles WHERE user_id = $1', [id]),
    pool.query('SELECT permission_key FROM user_permissions WHERE user_id = $1', [id]),
  ]);
  const u = rows[0];
  res.json({
    user: {
      id: u.id,
      email: u.email,
      displayName: u.display_name,
      status: u.account_status,
      createdAt: u.created_at,
      emailVerifiedAt: u.email_verified_at,
      roleIds: roles.rows.map((r) => r.role_id),
      permissionKeys: perms.rows.map((p) => p.permission_key),
    },
  });
});

usersRouter.patch('/:id/status', requirePermission('users.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { status } = z.object({ status: z.enum(['active', 'disabled']) }).parse(req.body);
  assertNotSelf(req, id);
  await withTransaction(async (db) => {
    const { rowCount } = await db.query(`UPDATE users SET account_status = $2, updated_at = now() WHERE id = $1`, [
      id,
      status,
    ]);
    if (!rowCount) throw notFound('Este usuario no existe.');
    if (status === 'disabled') await revokeUserSessions(id, undefined, db);
  });
  await logSecurity(
    { type: status === 'disabled' ? 'account_disabled' : 'account_enabled', severity: 'warning', targetId: id },
    req,
  );
  res.json({ ok: true });
});

usersRouter.put('/:id/roles', requirePermission('users.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const roleIds = [...new Set(z.object({ roleIds: z.array(uuid).max(50) }).parse(req.body).roleIds)];
  assertNotSelf(req, id);

  await withTransaction(async (db) => {
    const exists = await db.query('SELECT 1 FROM users WHERE id = $1', [id]);
    if (!exists.rowCount) throw notFound('Este usuario no existe.');
    const valid = await db.query('SELECT count(*)::int AS n FROM roles WHERE id = ANY($1)', [roleIds]);
    if (valid.rows[0].n !== roleIds.length) throw badRequest('Algún rol no existe.');

    const before = await db.query('SELECT role_id FROM user_roles WHERE user_id = $1', [id]);
    const changed = diff(roleIds, before.rows.map((r) => r.role_id));
    if (changed.length) {
      const { rows } = await db.query('SELECT DISTINCT permission_key FROM role_permissions WHERE role_id = ANY($1)', [
        changed,
      ]);
      assertCanGrant(req, rows.map((r) => r.permission_key));
    }

    await db.query('DELETE FROM user_roles WHERE user_id = $1 AND NOT (role_id = ANY($2))', [id, roleIds]);
    await db.query(
      `INSERT INTO user_roles (user_id, role_id, granted_by) SELECT $1, unnest($2::uuid[]), $3
       ON CONFLICT DO NOTHING`,
      [id, roleIds, req.user!.id],
    );
  });
  await logSecurity({ type: 'user_roles_changed', severity: 'warning', targetId: id, metadata: { roleIds } }, req);
  res.json({ ok: true });
});

usersRouter.put('/:id/permissions', requirePermission('users.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const permissionKeys = [
    ...new Set(z.object({ permissionKeys: z.array(z.string().max(60)).max(100) }).parse(req.body).permissionKeys),
  ];
  assertNotSelf(req, id);

  await withTransaction(async (db) => {
    const exists = await db.query('SELECT 1 FROM users WHERE id = $1', [id]);
    if (!exists.rowCount) throw notFound('Este usuario no existe.');
    const valid = await db.query('SELECT count(*)::int AS n FROM permissions WHERE key = ANY($1)', [permissionKeys]);
    if (valid.rows[0].n !== permissionKeys.length) throw badRequest('Algún permiso no existe.');

    const before = await db.query('SELECT permission_key FROM user_permissions WHERE user_id = $1', [id]);
    assertCanGrant(req, diff(permissionKeys, before.rows.map((r) => r.permission_key)));

    await db.query('DELETE FROM user_permissions WHERE user_id = $1 AND NOT (permission_key = ANY($2))', [
      id,
      permissionKeys,
    ]);
    await db.query(
      `INSERT INTO user_permissions (user_id, permission_key, granted_by) SELECT $1, unnest($2::text[]), $3
       ON CONFLICT DO NOTHING`,
      [id, permissionKeys, req.user!.id],
    );
  });
  await logSecurity(
    { type: 'user_permissions_changed', severity: 'warning', targetId: id, metadata: { permissionKeys } },
    req,
  );
  res.json({ ok: true });
});
