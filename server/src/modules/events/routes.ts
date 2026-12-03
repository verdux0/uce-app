import { Router, type Request } from 'express';
import { z } from 'zod';
import { pool } from '../../db.ts';
import { denied, hasPermission, requirePermission } from '../../http/auth.ts';
import { badRequest, forbidden, notFound } from '../../http/errors.ts';
import { logSecurity } from '../security/log.ts';
import { parseMapsLink } from '../geo/parse.ts';

/**
 * Eventos (asambleas, charlas…). Los ve cualquier usuario con sesión.
 * Crear: events.create. Editar o borrar: events.edit, o quien lo creó si tiene events.create.
 * Mesas y campañas de firmas también se muestran en Eventos, pero viven en sus propios módulos.
 */
export const eventsRouter = Router();
const uuid = z.uuid();

const eventBody = z
  .object({
    title: z.string().trim().min(1, 'Escribe el título.').max(120, 'Máximo 120 caracteres.'),
    category: z.string({ error: 'Elige una categoría.' }).min(1, 'Elige una categoría.').max(40),
    description: z.string().trim().max(4000).default(''),
    startsAt: z.coerce.date({ error: 'Indica cuándo empieza.' }),
    endsAt: z.coerce.date().nullable().default(null),
    place: z.string().trim().max(250).default(''),
    mapsUrl: z
      .string()
      .trim()
      .max(1000)
      .nullable()
      .default(null)
      .transform((v) => v || null)
      .refine((v) => !v || parseMapsLink(v).kind !== 'invalid', 'No es un enlace de Google Maps.'),
  })
  .refine((b) => !b.endsAt || b.endsAt > b.startsAt, { path: ['endsAt'], message: 'Tiene que terminar después de empezar.' });

const SELECT_EVENT = `
  SELECT e.*, c.name AS category_name, u.display_name AS created_by_name
    FROM events e
    JOIN event_categories c ON c.key = e.category
    LEFT JOIN users u ON u.id = e.created_by`;

function canChange(req: Request, row: { created_by: string | null }) {
  return hasPermission(req, 'events.edit') || (hasPermission(req, 'events.create') && row.created_by === req.user!.id);
}

const eventApi = (r: any, req: Request) => ({
  id: r.id,
  title: r.title,
  category: r.category,
  categoryName: r.category_name,
  description: r.description,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  place: r.place,
  mapsUrl: r.maps_url,
  createdBy: r.created_by_name,
  can: { edit: canChange(req, r), delete: canChange(req, r) },
});

async function getRow(id: string) {
  const { rows } = await pool.query(`${SELECT_EVENT} WHERE e.id = $1`, [id]);
  if (!rows[0]) throw notFound('Este evento no existe o se ha borrado.');
  return rows[0];
}

async function assertCategory(key: string) {
  const { rowCount } = await pool.query('SELECT 1 FROM event_categories WHERE key = $1', [key]);
  if (!rowCount) throw badRequest('Revisa los campos marcados.', { category: 'Elige una categoría.' });
}

eventsRouter.get('/events/categories', async (_req, res) => {
  const { rows } = await pool.query('SELECT key, name FROM event_categories ORDER BY sort_order, name');
  res.json({ categories: rows });
});

/** scope=upcoming (por defecto): los que no han terminado, los más próximos primero. past: historial. */
eventsRouter.get('/events', async (req, res) => {
  const { scope, category } = z
    .object({ scope: z.enum(['upcoming', 'past']).default('upcoming'), category: z.string().max(40).optional() })
    .parse(req.query);
  // Sin hora de fin, un evento se da por terminado 3 horas después de empezar.
  const end = `coalesce(e.ends_at, e.starts_at + interval '3 hours')`;
  const { rows } = await pool.query(
    `${SELECT_EVENT}
      WHERE ${scope === 'upcoming' ? `${end} >= now()` : `${end} < now()`}
        AND ($1::text IS NULL OR e.category = $1)
      ORDER BY e.starts_at ${scope === 'upcoming' ? 'ASC' : 'DESC'}
      LIMIT 200`,
    [category ?? null],
  );
  res.json({ events: rows.map((r) => eventApi(r, req)) });
});

eventsRouter.get('/events/:id', async (req, res) => {
  res.json({ event: eventApi(await getRow(uuid.parse(req.params.id)), req) });
});

eventsRouter.post('/events', requirePermission('events.create', 'events.edit'), async (req, res) => {
  const b = eventBody.parse(req.body);
  await assertCategory(b.category);
  const { rows } = await pool.query(
    `INSERT INTO events (title, category, description, starts_at, ends_at, place, maps_url, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [b.title, b.category, b.description, b.startsAt, b.endsAt, b.place, b.mapsUrl, req.user!.id],
  );
  await logSecurity({ type: 'event_created', targetId: rows[0].id }, req);
  res.status(201).json({ event: eventApi(await getRow(rows[0].id), req) });
});

eventsRouter.put('/events/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const row = await getRow(id);
  if (!canChange(req, row)) {
    await denied(req, 'events.edit').catch(() => {});
    throw forbidden();
  }
  const b = eventBody.parse(req.body);
  await assertCategory(b.category);
  await pool.query(
    `UPDATE events SET title = $2, category = $3, description = $4, starts_at = $5, ends_at = $6, place = $7,
            maps_url = $8, updated_at = now()
      WHERE id = $1`,
    [id, b.title, b.category, b.description, b.startsAt, b.endsAt, b.place, b.mapsUrl],
  );
  await logSecurity({ type: 'event_changed', targetId: id }, req);
  res.json({ event: eventApi(await getRow(id), req) });
});

eventsRouter.delete('/events/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const row = await getRow(id);
  if (!canChange(req, row)) {
    await denied(req, 'events.edit').catch(() => {});
    throw forbidden();
  }
  await pool.query('DELETE FROM events WHERE id = $1', [id]);
  await logSecurity({ type: 'event_deleted', severity: 'warning', targetId: id, metadata: { title: row.title } }, req);
  res.json({ ok: true });
});
