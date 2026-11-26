import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db.ts';
import { requirePermission } from '../../http/auth.ts';

export const securityRouter = Router();
securityRouter.use(requirePermission('security.view'));

securityRouter.get('/log', async (req, res) => {
  const q = z
    .object({
      severity: z.enum(['info', 'warning', 'critical']).optional(),
      before: z.coerce.number().int().positive().optional(),
    })
    .parse(req.query);
  const { rows } = await pool.query(
    `SELECT l.id, l.event_type, l.severity, l.actor_id, u.display_name AS actor_name, l.target_id,
            host(l.ip) AS ip, l.description, l.created_at
       FROM security_log l LEFT JOIN users u ON u.id = l.actor_id
      WHERE ($1::text IS NULL OR l.severity = $1) AND ($2::bigint IS NULL OR l.id < $2)
      ORDER BY l.id DESC LIMIT 100`,
    [q.severity ?? null, q.before ?? null],
  );
  res.json({
    entries: rows.map((r) => ({
      id: Number(r.id),
      type: r.event_type,
      severity: r.severity,
      actor: r.actor_id ? { id: r.actor_id, displayName: r.actor_name } : null,
      targetId: r.target_id,
      ip: r.ip,
      description: r.description,
      createdAt: r.created_at,
    })),
  });
});
