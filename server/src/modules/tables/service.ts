import type { Request } from 'express';
import { pool, withTransaction, type Db } from '../../db.ts';
import { hasPermission } from '../../http/auth.ts';
import { badRequest, conflict, notFound } from '../../http/errors.ts';
import { fetchPlacePhoto } from '../geo/external.ts';
import { googleMapsUrl } from '../geo/parse.ts';

export type TableStatus = 'upcoming' | 'active' | 'finished';

const SELECT_TABLE = `
  SELECT t.*, u.display_name AS organizer_name,
         table_status(t.starts_at, t.ends_at, t.status_override) AS status,
         (SELECT count(*)::int FROM table_attendance a
           WHERE a.table_id = t.id AND a.cancelled_at IS NULL) AS attendee_count,
         EXISTS (SELECT 1 FROM table_attendance a
                  WHERE a.table_id = t.id AND a.user_id = $1 AND a.cancelled_at IS NULL) AS attending,
         -- Resumen: siempre agregado, sin datos personales.
         (SELECT count(*)::int FROM table_people tp WHERE tp.table_id = t.id) AS s_people,
         (SELECT count(*)::int FROM signature_records sr WHERE sr.table_id = t.id) AS s_signatures,
         (SELECT count(*)::int FROM sales sa WHERE sa.table_id = t.id) AS s_sales,
         (SELECT coalesce(sum(si.quantity), 0)::int FROM sales sa JOIN sale_items si ON si.sale_id = sa.id
           WHERE sa.table_id = t.id) AS s_units,
         (SELECT coalesce(sum(sa.total_cents), 0)::int FROM sales sa WHERE sa.table_id = t.id) AS s_revenue,
         (SELECT coalesce(sum(pr.quantity), 0)::int FROM propaganda_records pr WHERE pr.table_id = t.id) AS s_material,
         -- Funciones activas (botones de la mesa), con la campaña si la tienen.
         (SELECT coalesce(json_agg(json_build_object('key', f.function_key, 'name', ft.name,
                                                     'campaignId', f.campaign_id, 'campaignName', c.name)
                                   ORDER BY ft.sort_order), '[]')
            FROM activity_table_functions f
            JOIN table_function_types ft ON ft.key = f.function_key AND ft.active
            LEFT JOIN signature_campaigns c ON c.id = f.campaign_id
           WHERE f.table_id = t.id) AS functions,
         ti.credit_url AS image_credit, ti.fetched_at AS image_at
    FROM activity_tables t
    JOIN users u ON u.id = t.organizer_id
    LEFT JOIN table_images ti ON ti.table_id = t.id`;

/** Convierte una fila en la respuesta de la API, con lo que el usuario puede hacer. */
export function toApi(row: any, req: Request) {
  const isOrganizer = row.organizer_id === req.user!.id;
  const canManage = hasPermission(req, 'tables.manage');
  const finished = row.status === 'finished';
  return {
    id: row.id,
    name: row.name,
    organizer: { id: row.organizer_id, displayName: row.organizer_name },
    description: row.description,
    zone: row.zone,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    /** Enlace guardado o, si solo hay coordenadas, uno generado. */
    mapsUrl: row.maps_url ?? (row.lat !== null ? googleMapsUrl(row.lat, row.lng) : null),
    wikidata: row.place_wikidata,
    image: row.image_at
      ? { url: `/api/tables/${row.id}/image?v=${new Date(row.image_at).getTime()}`, creditUrl: row.image_credit }
      : null,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    maxAttendees: row.max_attendees,
    attendeeCount: row.attendee_count,
    status: row.status as TableStatus,
    statusForced: row.status_override !== null,
    attending: row.attending,
    createdAt: row.created_at,
    /** Funciones activas: la mesa solo muestra estos botones. */
    functions: (row.functions as any[]).map((f) => ({
      key: f.key as string,
      name: f.name as string,
      campaign: f.campaignId ? { id: f.campaignId as string, name: f.campaignName as string } : null,
    })),
    summary: {
      people: row.s_people,
      signatures: row.s_signatures,
      sales: row.s_sales,
      units: row.s_units,
      revenueCents: row.s_revenue,
      material: row.s_material,
    },
    can: {
      edit: canManage || (!finished && isOrganizer && hasPermission(req, 'tables.edit')),
      finish: !finished && (canManage || (isOrganizer && hasPermission(req, 'tables.edit'))),
      delete: canManage || (isOrganizer && hasPermission(req, 'tables.delete')),
      forceStatus: canManage,
      viewAttendees: hasPermission(req, 'tables.attendees.view'),
    },
  };
}

export async function listTables(req: Request, scope: 'current' | 'finished') {
  const where =
    scope === 'current'
      ? `WHERE table_status(t.starts_at, t.ends_at, t.status_override) <> 'finished' ORDER BY t.starts_at ASC LIMIT 200`
      : `WHERE table_status(t.starts_at, t.ends_at, t.status_override) = 'finished' ORDER BY t.starts_at DESC LIMIT 100`;
  const { rows } = await pool.query(`${SELECT_TABLE} ${where}`, [req.user!.id]);
  return rows.map((r) => toApi(r, req));
}

export async function getTableRow(req: Request, id: string, db: Db = pool) {
  const { rows } = await db.query(`${SELECT_TABLE} WHERE t.id = $2`, [req.user!.id, id]);
  if (!rows[0]) throw notFound('Esta mesa no existe o se ha borrado.');
  return rows[0];
}

export async function getTable(req: Request, id: string) {
  return toApi(await getTableRow(req, id), req);
}

/**
 * Asistir a una mesa. La fila de la mesa se bloquea (FOR UPDATE) durante la transacción,
 * así que dos peticiones simultáneas no pueden ocupar la misma última plaza.
 * Es idempotente: si ya asistes, no hace nada.
 */
export async function attend(req: Request, tableId: string) {
  const userId = req.user!.id;
  await withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT max_attendees, table_status(starts_at, ends_at, status_override) AS status
         FROM activity_tables WHERE id = $1 FOR UPDATE`,
      [tableId],
    );
    const table = rows[0];
    if (!table) throw notFound('Esta mesa no existe o se ha borrado.');
    if (table.status === 'finished') throw conflict('table_finished', 'Esta mesa ya ha terminado.');

    const mine = await db.query(
      `SELECT 1 FROM table_attendance WHERE table_id = $1 AND user_id = $2 AND cancelled_at IS NULL`,
      [tableId, userId],
    );
    if (mine.rowCount) return;

    const count = await db.query(
      `SELECT count(*)::int AS n FROM table_attendance WHERE table_id = $1 AND cancelled_at IS NULL`,
      [tableId],
    );
    if (count.rows[0].n >= table.max_attendees) throw conflict('table_full', 'No quedan plazas en esta mesa.');

    await db.query(
      `INSERT INTO table_attendance (table_id, user_id) VALUES ($1, $2)
       ON CONFLICT (table_id, user_id) DO UPDATE SET cancelled_at = NULL, attended_at = now()`,
      [tableId, userId],
    );
  });
}

/** Cancelar la asistencia: solo mientras la mesa no haya terminado. */
export async function cancelAttendance(req: Request, tableId: string) {
  await withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT table_status(starts_at, ends_at, status_override) AS status FROM activity_tables WHERE id = $1 FOR UPDATE`,
      [tableId],
    );
    if (!rows[0]) throw notFound('Esta mesa no existe o se ha borrado.');
    if (rows[0].status === 'finished') {
      throw conflict('table_finished', 'La mesa ya ha terminado: no se puede cancelar la asistencia.');
    }
    await db.query(
      `UPDATE table_attendance SET cancelled_at = now()
        WHERE table_id = $1 AND user_id = $2 AND cancelled_at IS NULL`,
      [tableId, req.user!.id],
    );
  });
}

/**
 * Mantiene la imagen de referencia al día con el lugar elegido: si hay lugar de Wikidata con foto,
 * se descarga (una vez) y se guarda; si se quita el lugar, se borra. Un fallo nunca impide guardar la mesa.
 */
export async function syncTableImage(tableId: string, wikidata: string | null) {
  try {
    if (!wikidata) {
      await pool.query('DELETE FROM table_images WHERE table_id = $1', [tableId]);
      return;
    }
    const photo = await fetchPlacePhoto(wikidata);
    if (!photo) {
      await pool.query('DELETE FROM table_images WHERE table_id = $1', [tableId]);
      return;
    }
    await pool.query(
      `INSERT INTO table_images (table_id, content_type, bytes, credit_url) VALUES ($1, $2, $3, $4)
       ON CONFLICT (table_id) DO UPDATE SET content_type = $2, bytes = $3, credit_url = $4, fetched_at = now()`,
      [tableId, photo.contentType, photo.bytes, photo.creditUrl],
    );
  } catch (err) {
    console.warn(`No se pudo obtener la foto del lugar ${wikidata}:`, (err as Error).message);
  }
}

export interface FunctionInput {
  key: string;
  campaignId: string | null;
}

/** Catálogo de funciones que se pueden activar en una mesa. */
export async function listFunctionTypes(db: Db = pool) {
  const { rows } = await db.query(
    'SELECT key, name, description, requires_campaign FROM table_function_types WHERE active ORDER BY sort_order, key',
  );
  return rows.map((r) => ({ key: r.key, name: r.name, description: r.description, requiresCampaign: r.requires_campaign }));
}

/**
 * Guarda las funciones activas de una mesa (sustituye las anteriores).
 * Firmas (y cualquier función con requires_campaign) exige una campaña existente; además lo
 * garantiza un trigger en la base de datos. No se puede asociar una campaña cerrada nueva.
 */
export async function saveFunctions(db: Db, tableId: string, input: FunctionInput[]) {
  const keys = input.map((f) => f.key);
  if (new Set(keys).size !== keys.length) throw badRequest('Hay una función repetida.');
  const types = new Map((await listFunctionTypes(db)).map((t) => [t.key, t]));
  const previous = new Map(
    (await db.query('SELECT function_key, campaign_id FROM activity_table_functions WHERE table_id = $1', [tableId])).rows.map(
      (r) => [r.function_key as string, r.campaign_id as string | null],
    ),
  );
  const clean: FunctionInput[] = [];
  for (const f of input) {
    const type = types.get(f.key);
    if (!type) throw badRequest('Revisa las funciones de la mesa.', { functions: `Función desconocida: ${f.key}.` });
    if (!type.requiresCampaign) {
      clean.push({ key: f.key, campaignId: null });
      continue;
    }
    if (!f.campaignId) {
      throw badRequest('Elige la campaña para la que se recogen firmas.', {
        campaignId: 'Para recoger firmas hay que elegir una campaña.',
      });
    }
    const c = await db.query('SELECT status FROM signature_campaigns WHERE id = $1', [f.campaignId]);
    if (!c.rows[0]) throw badRequest('Esa campaña no existe.', { campaignId: 'Esa campaña no existe.' });
    if (c.rows[0].status === 'closed' && previous.get(f.key) !== f.campaignId) {
      throw badRequest('Esa campaña está cerrada.', { campaignId: 'Esa campaña está cerrada: elige otra.' });
    }
    clean.push(f);
  }
  await db.query('DELETE FROM activity_table_functions WHERE table_id = $1 AND NOT (function_key = ANY($2))', [
    tableId,
    clean.map((f) => f.key),
  ]);
  for (const f of clean) {
    await db.query(
      `INSERT INTO activity_table_functions (table_id, function_key, campaign_id) VALUES ($1, $2, $3)
       ON CONFLICT (table_id, function_key) DO UPDATE SET campaign_id = EXCLUDED.campaign_id`,
      [tableId, f.key, f.campaignId],
    );
  }
}
