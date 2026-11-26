import type { Request } from 'express';
import { pool, withTransaction, type Db } from '../../db.ts';
import { hasPermission } from '../../http/auth.ts';
import { conflict, notFound } from '../../http/errors.ts';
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
