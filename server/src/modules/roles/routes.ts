import { Router } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.ts';
import { requirePermission } from '../../http/auth.ts';
import { badRequest, conflict, notFound } from '../../http/errors.ts';
import { logSecurity } from '../security/log.ts';
import { assertCanGrant } from '../users/routes.ts';

export const rolesRouter = Router();

const roleBody = z.object({
  name: z.string().trim().min(1, 'Escribe un nombre.').max(60),
  description: z.string().trim().max(200).default(''),
  permissionKeys: z.array(z.string().max(60)).max(100).transform((k) => [...new Set(k)]),
});

rolesRouter.get('/permissions', requirePermission('users.view'), async (_req, res) => {
  const { rows } = await pool.query('SELECT key, description FROM permissions ORDER BY key');
  res.json({ permissions: rows });
});

rolesRouter.get('/', requirePermission('users.view'), async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT r.id, r.key, r.name, r.description, r.is_default,
            COALESCE(array_agg(rp.permission_key ORDER BY rp.permission_key)
                     FILTER (WHERE rp.permission_key IS NOT NULL), '{}') AS permission_keys,
            (SELECT count(*)::int FROM user_roles ur WHERE ur.role_id = r.id) AS user_count
       FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id
      GROUP BY r.id ORDER BY r.created_at, r.name`,
  );
  res.json({
    roles: rows.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      isDefault: r.is_default,
      permissionKeys: r.permission_keys,
      userCount: r.user_count,
    })),
  });
});

async function setRolePermissions(db: PoolClient, roleId: string, keys: string[]) {
  const valid = await db.query('SELECT count(*)::int AS n FROM permissions WHERE key = ANY($1)', [keys]);
  if (valid.rows[0].n !== keys.length) throw badRequest('Algún permiso no existe.');
  await db.query('DELETE FROM role_permissions WHERE role_id = $1 AND NOT (permission_key = ANY($2))', [roleId, keys]);
  await db.query(
    'INSERT INTO role_permissions (role_id, permission_key) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING',
    [roleId, keys],
  );
}

const slug = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]+/g, '_')
    .replace(/^_|_$/g, '') || 'rol';

rolesRouter.post('/', requirePermission('users.manage'), async (req, res) => {
  const body = roleBody.parse(req.body);
  assertCanGrant(req, body.permissionKeys);
  const id = await withTransaction(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO roles (key, name, description)
       VALUES ($1 || '_' || translate(substr(md5(random()::text), 1, 6), '0123456789', 'ghijklmnop'), $2, $3)
       RETURNING id`,
      [slug(body.name), body.name, body.description],
    );
    await setRolePermissions(db, rows[0].id, body.permissionKeys);
    return rows[0].id as string;
  });
  await logSecurity({ type: 'role_created', severity: 'warning', targetId: id, metadata: body }, req);
  res.status(201).json({ id });
});

rolesRouter.put('/:id', requirePermission('users.manage'), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const body = roleBody.parse(req.body);
  await withTransaction(async (db) => {
    const before = await db.query('SELECT permission_key FROM role_permissions WHERE role_id = $1', [id]);
    const beforeKeys: string[] = before.rows.map((r) => r.permission_key);
    assertCanGrant(req, [
      ...body.permissionKeys.filter((k) => !beforeKeys.includes(k)),
      ...beforeKeys.filter((k) => !body.permissionKeys.includes(k)),
    ]);
    const { rowCount } = await db.query('UPDATE roles SET name = $2, description = $3 WHERE id = $1', [
      id,
      body.name,
      body.description,
    ]);
    if (!rowCount) throw notFound('Este rol no existe.');
    await setRolePermissions(db, id, body.permissionKeys);
  });
  await logSecurity({ type: 'role_changed', severity: 'warning', targetId: id, metadata: body }, req);
  res.json({ ok: true });
});

rolesRouter.delete('/:id', requirePermission('users.manage'), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const { rows } = await pool.query(
    `SELECT is_default, (SELECT count(*)::int FROM user_roles WHERE role_id = $1) AS n FROM roles WHERE id = $1`,
    [id],
  );
  if (!rows[0]) throw notFound('Este rol no existe.');
  if (rows[0].is_default) throw conflict('role_default', 'No se puede borrar el rol que se asigna al registrarse.');
  if (rows[0].n > 0) throw conflict('role_in_use', 'Quita este rol a sus usuarios antes de borrarlo.');
  await pool.query('DELETE FROM roles WHERE id = $1', [id]);
  await logSecurity({ type: 'role_deleted', severity: 'warning', targetId: id }, req);
  res.json({ ok: true });
});
