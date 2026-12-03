import { Router, type Request } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.ts';
import { denied, requirePermission } from '../../http/auth.ts';
import { badRequest, forbidden, notFound } from '../../http/errors.ts';
import { logSecurity } from '../security/log.ts';
import {
  attend,
  cancelAttendance,
  getTable,
  getTableRow,
  listFunctionTypes,
  listTables,
  saveFunctions,
  syncTableImage,
  toApi,
} from './service.ts';
import { parseMapsLink } from '../geo/parse.ts';

export const tablesRouter = Router();
tablesRouter.use(requirePermission('tables.view'));

const id = z.uuid();
const optionalCoord = (min: number, max: number) => z.number().min(min).max(max).nullable().default(null);

const tableBody = z
  .object({
    name: z.string().trim().min(1, 'Escribe el nombre de la mesa.').max(120, 'Máximo 120 caracteres.'),
    description: z.string().trim().max(2000).default(''),
    zone: z.string().trim().max(120).default(''),
    address: z.string().trim().max(250).default(''),
    lat: optionalCoord(-90, 90),
    lng: optionalCoord(-180, 180),
    startsAt: z.coerce.date({ error: 'Indica cuándo empieza.' }),
    endsAt: z.coerce.date({ error: 'Indica cuándo termina.' }),
    /** Enlace de Google Maps tal como lo pegó el usuario (se muestra como «Abrir en Google Maps»). */
    mapsUrl: z
      .string()
      .trim()
      .max(1000)
      .nullable()
      .default(null)
      .transform((v) => v || null)
      .refine((v) => !v || parseMapsLink(v).kind !== 'invalid', 'No es un enlace de Google Maps.'),
    /** Lugar de Wikidata del resultado de búsqueda: sirve para la foto de referencia. */
    wikidata: z
      .string()
      .regex(/^Q\d{1,12}$/)
      .nullable()
      .default(null),
    maxAttendees: z.coerce
      .number({ error: 'Indica cuántas plazas hay.' })
      .int('Las plazas deben ser un número entero.')
      .min(1, 'Tiene que haber al menos 1 plaza.')
      .max(1000, 'Máximo 1000 plazas.'),
    /**
     * Funciones activas (botones de la mesa). Si no llega al editar, se mantienen las que había.
     * Firmas exige campaignId.
     */
    functions: z
      .array(z.object({ key: z.string().max(40), campaignId: z.uuid().nullable().default(null) }))
      .max(20)
      .optional(),
  })
  .refine((b) => b.endsAt > b.startsAt, { path: ['endsAt'], message: 'Tiene que terminar después de empezar.' })
  .refine((b) => (b.lat === null) === (b.lng === null), {
    path: ['lng'],
    message: 'Indica latitud y longitud, o ninguna de las dos.',
  });

/** Comprueba un permiso "sobre mis mesas" (edit/delete) o tables.manage para cualquiera. */
async function assertCan(req: Request, row: any, action: 'edit' | 'delete' | 'finish') {
  const allowed = toApi(row, req).can[action];
  if (!allowed) {
    await denied(req, `tables.${action}`).catch(() => {});
    throw row.status === 'finished' && action !== 'delete'
      ? forbidden('La mesa ya ha terminado. Solo un administrador puede corregirla.')
      : forbidden();
  }
}

tablesRouter.get('/', async (req, res) => {
  const scope = z.enum(['current', 'finished']).default('current').parse(req.query.scope);
  res.json({ tables: await listTables(req, scope) });
});

/** Funciones que se pueden activar en una mesa (formulario de crear/editar). */
tablesRouter.get('/functions', async (_req, res) => {
  res.json({ functions: await listFunctionTypes() });
});

tablesRouter.get('/:id', async (req, res) => {
  res.json({ table: await getTable(req, id.parse(req.params.id)) });
});

tablesRouter.post('/', requirePermission('tables.create'), async (req, res) => {
  const b = tableBody.parse(req.body);
  const tableId = await withTransaction(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO activity_tables (name, organizer_id, description, zone, address, lat, lng, starts_at, ends_at, max_attendees,
                                    maps_url, place_wikidata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [b.name, req.user!.id, b.description, b.zone, b.address, b.lat, b.lng, b.startsAt, b.endsAt, b.maxAttendees,
       b.mapsUrl, b.wikidata],
    );
    await saveFunctions(db, rows[0].id, b.functions ?? []);
    return rows[0].id as string;
  });
  if (b.wikidata) await syncTableImage(tableId, b.wikidata);
  res.status(201).json({ table: await getTable(req, tableId) });
});

tablesRouter.put('/:id', async (req, res) => {
  const tableId = id.parse(req.params.id);
  const b = tableBody.parse(req.body);
  let placeChanged = false;
  await withTransaction(async (db) => {
    // Bloquea la mesa para que nadie se apunte mientras se reduce la capacidad.
    await db.query('SELECT 1 FROM activity_tables WHERE id = $1 FOR UPDATE', [tableId]);
    const row = await getTableRow(req, tableId, db);
    await assertCan(req, row, 'edit');
    if (b.maxAttendees < row.attendee_count) {
      throw badRequest('Hay más asistentes que plazas.', {
        maxAttendees: `Ya hay ${row.attendee_count} asistentes: no puedes poner menos plazas.`,
      });
    }
    await db.query(
      `UPDATE activity_tables SET name = $2, description = $3, zone = $4, address = $5, lat = $6, lng = $7,
              starts_at = $8, ends_at = $9, max_attendees = $10, maps_url = $11, place_wikidata = $12, updated_at = now()
        WHERE id = $1`,
      [tableId, b.name, b.description, b.zone, b.address, b.lat, b.lng, b.startsAt, b.endsAt, b.maxAttendees,
       b.mapsUrl, b.wikidata],
    );
    if (b.functions) await saveFunctions(db, tableId, b.functions);
    placeChanged = row.place_wikidata !== b.wikidata;
    if (row.status === 'finished') {
      await logSecurity({ type: 'table_corrected', severity: 'warning', targetId: tableId }, req, db);
    }
  });
  if (placeChanged) await syncTableImage(tableId, b.wikidata);
  res.json({ table: await getTable(req, tableId) });
});

/** Imagen de referencia de la mesa (servida desde aquí: el navegador no contacta con Wikimedia). */
tablesRouter.get('/:id/image', async (req, res) => {
  const tableId = id.parse(req.params.id);
  const { rows } = await pool.query('SELECT content_type, bytes FROM table_images WHERE table_id = $1', [tableId]);
  if (!rows[0]) throw notFound();
  res.set('Cache-Control', 'private, max-age=86400').type(rows[0].content_type).send(rows[0].bytes);
});

tablesRouter.delete('/:id', async (req, res) => {
  const tableId = id.parse(req.params.id);
  const row = await getTableRow(req, tableId);
  await assertCan(req, row, 'delete');
  await pool.query('DELETE FROM activity_tables WHERE id = $1', [tableId]);
  await logSecurity(
    { type: 'table_deleted', severity: 'warning', targetId: tableId, metadata: { name: row.name } },
    req,
  );
  res.json({ ok: true });
});

/** Finalizar ahora: adelanta el fin a este momento (o fuerza "finalizada" si aún no había empezado). */
tablesRouter.post('/:id/finish', async (req, res) => {
  const tableId = id.parse(req.params.id);
  const row = await getTableRow(req, tableId);
  await assertCan(req, row, 'finish');
  await pool.query(
    `UPDATE activity_tables
        SET ends_at = CASE WHEN now() > starts_at THEN now() ELSE ends_at END,
            status_override = CASE WHEN now() > starts_at THEN NULL ELSE 'finished' END,
            updated_at = now()
      WHERE id = $1`,
    [tableId],
  );
  await logSecurity({ type: 'table_finished', targetId: tableId }, req);
  res.json({ table: await getTable(req, tableId) });
});

/** Forzar el estado: solo tables.manage, y queda registrado. null vuelve al estado calculado. */
tablesRouter.put('/:id/status', requirePermission('tables.manage'), async (req, res) => {
  const tableId = id.parse(req.params.id);
  const { status } = z.object({ status: z.enum(['upcoming', 'active', 'finished']).nullable() }).parse(req.body);
  const row = await getTableRow(req, tableId);
  await pool.query('UPDATE activity_tables SET status_override = $2, updated_at = now() WHERE id = $1', [
    tableId,
    status,
  ]);
  await logSecurity(
    {
      type: 'table_status_forced',
      severity: 'warning',
      targetId: tableId,
      metadata: { from: row.status, forced: status },
    },
    req,
  );
  res.json({ table: await getTable(req, tableId) });
});

tablesRouter.post('/:id/attend', async (req, res) => {
  const tableId = id.parse(req.params.id);
  await attend(req, tableId);
  res.json({ table: await getTable(req, tableId) });
});

tablesRouter.delete('/:id/attend', async (req, res) => {
  const tableId = id.parse(req.params.id);
  await cancelAttendance(req, tableId);
  res.json({ table: await getTable(req, tableId) });
});

tablesRouter.get('/:id/attendees', requirePermission('tables.attendees.view'), async (req, res) => {
  const tableId = id.parse(req.params.id);
  await getTableRow(req, tableId); // 404 si no existe
  const { rows } = await pool.query(
    `SELECT u.id, u.display_name, a.attended_at
       FROM table_attendance a JOIN users u ON u.id = a.user_id
      WHERE a.table_id = $1 AND a.cancelled_at IS NULL
      ORDER BY a.attended_at`,
    [tableId],
  );
  res.json({
    attendees: rows.map((r) => ({ userId: r.id, displayName: r.display_name, attendedAt: r.attended_at })),
  });
});

