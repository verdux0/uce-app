import express, { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.ts';
import { hasPermission, requirePermission } from '../../http/auth.ts';
import { decryptJson, encryptJson } from '../../http/crypto.ts';
import { badRequest, notFound } from '../../http/errors.ts';
import { logSecurity } from '../security/log.ts';
import { detectImageType } from '../geo/external.ts';
import { assertEnabled } from '../settings/routes.ts';
import { assertCanRecord, assertCanUndo, logSensitiveAccess } from '../tools/access.ts';

export const signaturesRouter = Router();
const uuid = z.uuid();

// ---------- Formularios de campaña ----------

export const formField = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, 'Clave no válida (minúsculas, números y _).'),
  label: z.string().trim().min(1).max(120),
  type: z.enum(['text', 'number', 'date', 'checkbox']),
  required: z.boolean().default(false),
});
export type FormField = z.infer<typeof formField>;

const isoDay = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida.'), z.literal(''), z.null()])
  .default(null)
  .transform((v) => v || null);

const campaignBody = z.object({
  name: z.string().trim().min(1, 'Escribe el nombre de la campaña.').max(120),
  description: z.string().trim().max(2000).default(''),
  status: z.enum(['active', 'closed']).default('active'),
  startsOn: isoDay,
  endsOn: isoDay,
  /** Objetivo de firmas (opcional). */
  goal: z.coerce
    .number({ error: 'Escribe un número.' })
    .int('Tiene que ser un número entero.')
    .min(1, 'Al menos 1.')
    .max(10_000_000)
    .nullable()
    .default(null),
  formSchema: z
    .array(formField)
    .max(20, 'Máximo 20 campos: pide solo los datos necesarios.')
    .refine((f) => new Set(f.map((x) => x.key)).size === f.length, 'Hay dos campos con la misma clave.'),
}).refine((b) => !b.startsOn || !b.endsOn || b.endsOn >= b.startsOn, {
  path: ['endsOn'],
  message: 'Tiene que terminar después de empezar.',
});

/** DNI/NIE completos: prohibidos por defecto (prompt maestro §4.2). */
const FULL_ID = /\b\d{8}\s*-?\s*[A-Za-z]\b|\b[XYZxyz]\s*-?\s*\d{7}\s*-?\s*[A-Za-z]\b/;

/** Valida los datos enviados contra el formulario de la campaña. Descarta claves desconocidas. */
export function validateFormData(schema: FormField[], data: Record<string, unknown>) {
  const out: Record<string, string | number | boolean> = {};
  const fields: Record<string, string> = {};
  for (const f of schema) {
    const v = data[f.key];
    const empty = v === undefined || v === null || v === '' || (f.type === 'checkbox' && v !== true);
    if (empty) {
      if (f.required) fields[`data.${f.key}`] = f.type === 'checkbox' ? 'Hay que marcar esta casilla.' : 'Este campo es obligatorio.';
      continue;
    }
    if (f.type === 'checkbox') out[f.key] = true;
    else if (f.type === 'number') {
      const n = Number(v);
      if (!Number.isFinite(n)) fields[`data.${f.key}`] = 'Escribe un número.';
      else out[f.key] = n;
    } else if (f.type === 'date') {
      if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) fields[`data.${f.key}`] = 'Escribe una fecha válida.';
      else out[f.key] = v;
    } else {
      const s = String(v).trim().slice(0, 200);
      if (FULL_ID.test(s)) fields[`data.${f.key}`] = 'No se pueden guardar DNI/NIE completos.';
      else out[f.key] = s;
    }
  }
  if (Object.keys(fields).length) throw badRequest('Revisa los campos marcados.', fields);
  return out;
}

const toIsoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = (d: Date | string | null) => (d ? (typeof d === 'string' ? d.slice(0, 10) : toIsoDay(d)) : null);

/** Columnas calculadas comunes: «en curso» y fecha de la portada. */
const CAMPAIGN_SELECT = `
  SELECT c.*, (SELECT count(*)::int FROM signature_records r WHERE r.campaign_id = c.id) AS signature_count,
         (c.status = 'active' AND (c.starts_on IS NULL OR c.starts_on <= current_date)
                              AND (c.ends_on IS NULL OR c.ends_on >= current_date)) AS is_current,
         cc.updated_at AS cover_at
    FROM signature_campaigns c LEFT JOIN campaign_covers cc ON cc.campaign_id = c.id`;

const campaignApi = (r: any) => ({
  id: r.id,
  name: r.name,
  description: r.description,
  status: r.status,
  startsOn: day(r.starts_on),
  endsOn: day(r.ends_on),
  /** En curso: activa y dentro de sus fechas (si las tiene). Solo en estas se pueden recoger firmas. */
  current: r.is_current,
  coverUrl: r.cover_at ? `/api/campaigns/${r.id}/cover?v=${new Date(r.cover_at).getTime()}` : null,
  formSchema: r.form_schema,
  /** Objetivo de firmas (null = sin objetivo). */
  goal: r.goal,
  signatureCount: r.signature_count ?? 0,
  createdAt: r.created_at,
});

signaturesRouter.get('/campaigns', async (req, res) => {
  const manager = hasPermission(req, 'signatures.manage');
  if (!manager) await assertEnabled('signatures_enabled');
  // ?current=1: solo las que están en curso (herramienta «Firma» de la mesa).
  // Sin él: las activas que no han terminado (también las próximas, para el inicio). Gestión: todas.
  const onlyCurrent = req.query.current === '1';
  const { rows } = await pool.query(
    `SELECT * FROM (${CAMPAIGN_SELECT}) c
      WHERE ($1 OR (c.status = 'active' AND (c.ends_on IS NULL OR c.ends_on >= current_date)))
        AND (NOT $2 OR c.is_current)
      ORDER BY c.status, c.ends_on NULLS LAST, c.created_at DESC`,
    [manager && !onlyCurrent, onlyCurrent],
  );
  res.json({ campaigns: rows.map(campaignApi) });
});

signaturesRouter.post('/campaigns', requirePermission('signatures.manage'), async (req, res) => {
  const b = campaignBody.parse(req.body);
  const { rows } = await pool.query(
    `INSERT INTO signature_campaigns (name, description, status, form_schema, starts_on, ends_on, goal, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [b.name, b.description, b.status, JSON.stringify(b.formSchema), b.startsOn, b.endsOn, b.goal, req.user!.id],
  );
  await logSecurity({ type: 'campaign_created', targetId: rows[0].id }, req);
  res.status(201).json({ campaign: await getCampaign(rows[0].id) });
});

signaturesRouter.put('/campaigns/:id', requirePermission('signatures.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const b = campaignBody.parse(req.body);
  const { rowCount } = await pool.query(
    `UPDATE signature_campaigns SET name = $2, description = $3, status = $4, form_schema = $5, starts_on = $6, ends_on = $7,
            goal = $8
      WHERE id = $1`,
    [id, b.name, b.description, b.status, JSON.stringify(b.formSchema), b.startsOn, b.endsOn, b.goal],
  );
  if (!rowCount) throw notFound('Esta campaña no existe.');
  await logSecurity({ type: 'campaign_changed', targetId: id }, req);
  res.json({ campaign: await getCampaign(id) });
});

async function getCampaign(id: string) {
  const { rows } = await pool.query(`${CAMPAIGN_SELECT} WHERE c.id = $1`, [id]);
  if (!rows[0]) throw notFound('Esta campaña no existe.');
  return campaignApi(rows[0]);
}

// ---------- Portada de la campaña ----------
const MAX_COVER_BYTES = 3_000_000;

/**
 * Sube la portada como binario (image/jpeg, image/png o image/webp).
 * El cliente la reduce y la vuelve a codificar antes de subirla, lo que además elimina los
 * metadatos de la foto (p. ej. la ubicación GPS del móvil). El servidor comprueba el tipo real.
 */
signaturesRouter.put(
  '/campaigns/:id/cover',
  requirePermission('signatures.manage'),
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_COVER_BYTES }),
  async (req, res) => {
    const id = uuid.parse(req.params.id);
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const contentType = detectImageType(bytes);
    if (!contentType) throw badRequest('La imagen tiene que ser JPG, PNG o WebP.');
    const exists = await pool.query('SELECT 1 FROM signature_campaigns WHERE id = $1', [id]);
    if (!exists.rowCount) throw notFound('Esta campaña no existe.');
    await pool.query(
      `INSERT INTO campaign_covers (campaign_id, content_type, bytes, updated_by) VALUES ($1, $2, $3, $4)
       ON CONFLICT (campaign_id) DO UPDATE SET content_type = $2, bytes = $3, updated_by = $4, updated_at = now()`,
      [id, contentType, bytes, req.user!.id],
    );
    await logSecurity({ type: 'campaign_cover_changed', targetId: id }, req);
    res.json({ campaign: await getCampaign(id) });
  },
);

signaturesRouter.delete('/campaigns/:id/cover', requirePermission('signatures.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  await pool.query('DELETE FROM campaign_covers WHERE campaign_id = $1', [id]);
  res.json({ campaign: await getCampaign(id) });
});

signaturesRouter.get('/campaigns/:id/cover', async (req, res) => {
  if (!hasPermission(req, 'signatures.manage')) await assertEnabled('signatures_enabled');
  const id = uuid.parse(req.params.id);
  const { rows } = await pool.query('SELECT content_type, bytes FROM campaign_covers WHERE campaign_id = $1', [id]);
  if (!rows[0]) throw notFound();
  res.set('Cache-Control', 'private, max-age=86400').type(rows[0].content_type).send(rows[0].bytes);
});

// ---------- Registros de firma ----------

signaturesRouter.post('/tables/:tableId/signatures', async (req, res) => {
  const tableId = uuid.parse(req.params.tableId);
  const b = z
    .object({
      /** Opcional: la mesa ya tiene su campaña. Si llega, tiene que ser la misma. */
      campaignId: uuid.optional(),
      personId: uuid.nullable().default(null),
      method: z.enum(['physical', 'digital']),
      data: z.record(z.string(), z.unknown()).default({}),
    })
    .parse(req.body);

  await assertEnabled('signatures_enabled');
  const { campaignId } = await assertCanRecord(req, tableId, 'signatures');
  if (!campaignId) throw badRequest('Esta mesa no tiene campaña de firmas.');
  if (b.campaignId && b.campaignId !== campaignId) {
    throw badRequest('En esta mesa solo se recogen firmas para su campaña.');
  }

  const id = await withTransaction(async (db) => {
    const c = await db.query(
      `SELECT form_schema,
              (status = 'active' AND (starts_on IS NULL OR starts_on <= current_date)
                                 AND (ends_on IS NULL OR ends_on >= current_date)) AS is_current
         FROM signature_campaigns WHERE id = $1`,
      [campaignId],
    );
    if (!c.rows[0]) throw notFound('Esta campaña no existe.');
    if (!c.rows[0].is_current) throw badRequest('Esta campaña no está en curso (cerrada o fuera de sus fechas).');
    if (b.personId) {
      const p = await db.query('SELECT 1 FROM people WHERE id = $1', [b.personId]);
      if (!p.rowCount) throw notFound('Esta persona ya no existe.');
    }
    const data = validateFormData(c.rows[0].form_schema, b.data);

    const { rows } = await db.query(
      `INSERT INTO signature_records (campaign_id, table_id, person_id, collection_method, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [campaignId, tableId, b.personId, b.method, req.user!.id],
    );
    const enc = encryptJson(data);
    await db.query(
      'INSERT INTO signature_form_data (record_id, iv, auth_tag, ciphertext) VALUES ($1, $2, $3, $4)',
      [rows[0].id, enc.iv, enc.authTag, enc.ciphertext],
    );
    return rows[0].id as string;
  });
  res.status(201).json({ id });
});

signaturesRouter.delete('/signatures/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  await assertEnabled('signatures_enabled');
  const { rows } = await pool.query('SELECT created_by, table_id FROM signature_records WHERE id = $1', [id]);
  if (!rows[0]) throw notFound();
  if (!hasPermission(req, 'signatures.manage')) await assertCanUndo(req, rows[0]);
  await pool.query('DELETE FROM signature_records WHERE id = $1', [id]);
  if (hasPermission(req, 'signatures.manage')) await logSensitiveAccess(req, 'signature', 'delete', id);
  res.json({ ok: true });
});

const SIGNATURE_LIST_LIMIT = 2000;

/**
 * Listado SIN el contenido del formulario. Con campaignId es el registro de la campaña:
 * todas sus firmas, vengan de la mesa que vengan, con quién y cuándo las registró.
 */
signaturesRouter.get('/signatures', requirePermission('signatures.view'), async (req, res) => {
  await assertEnabled('signatures_enabled');
  const { campaignId } = z.object({ campaignId: uuid.optional() }).parse(req.query);
  const [{ rows }, total] = await Promise.all([
    pool.query(
      `SELECT r.id, r.signature_date, r.collection_method, r.review_status, r.created_at, r.table_id,
              c.name AS campaign_name, t.name AS table_name, u.display_name AS created_by_name,
              (r.person_id IS NOT NULL) AS has_person
         FROM signature_records r
         JOIN signature_campaigns c ON c.id = r.campaign_id
         LEFT JOIN activity_tables t ON t.id = r.table_id
         LEFT JOIN users u ON u.id = r.created_by
        WHERE $1::uuid IS NULL OR r.campaign_id = $1
        ORDER BY r.created_at DESC LIMIT ${SIGNATURE_LIST_LIMIT}`,
      [campaignId ?? null],
    ),
    pool.query('SELECT count(*)::int AS n FROM signature_records WHERE $1::uuid IS NULL OR campaign_id = $1', [
      campaignId ?? null,
    ]),
  ]);
  res.json({
    total: total.rows[0].n,
    signatures: rows.map((r) => ({
      id: r.id,
      campaignName: r.campaign_name,
      tableId: r.table_id,
      tableName: r.table_name,
      createdByName: r.created_by_name,
      date: r.signature_date,
      method: r.collection_method,
      reviewStatus: r.review_status,
      hasPerson: r.has_person,
      createdAt: r.created_at,
    })),
  });
});

/** Detalle con el contenido descifrado: cada consulta queda registrada. */
signaturesRouter.get('/signatures/:id', requirePermission('signatures.view'), async (req, res) => {
  await assertEnabled('signatures_enabled');
  const id = uuid.parse(req.params.id);
  const { rows } = await pool.query(
    `SELECT r.*, c.name AS campaign_name, c.form_schema, t.name AS table_name, p.name AS person_name,
            d.iv, d.auth_tag, d.ciphertext
       FROM signature_records r
       JOIN signature_campaigns c ON c.id = r.campaign_id
       LEFT JOIN activity_tables t ON t.id = r.table_id
       LEFT JOIN people p ON p.id = r.person_id
       LEFT JOIN signature_form_data d ON d.record_id = r.id
      WHERE r.id = $1`,
    [id],
  );
  const r = rows[0];
  if (!r) throw notFound();
  await logSensitiveAccess(req, 'signature', 'view', id);
  res.json({
    signature: {
      id: r.id,
      campaignName: r.campaign_name,
      tableName: r.table_name,
      personName: r.person_name,
      date: r.signature_date,
      method: r.collection_method,
      reviewStatus: r.review_status,
      formSchema: r.form_schema,
      data: r.ciphertext ? decryptJson({ iv: r.iv, authTag: r.auth_tag, ciphertext: r.ciphertext }) : {},
    },
  });
});

signaturesRouter.patch('/signatures/:id/review', requirePermission('signatures.manage'), async (req, res) => {
  await assertEnabled('signatures_enabled');
  const id = uuid.parse(req.params.id);
  const { status } = z.object({ status: z.enum(['pending', 'valid', 'rejected']) }).parse(req.body);
  const { rowCount } = await pool.query('UPDATE signature_records SET review_status = $2 WHERE id = $1', [id, status]);
  if (!rowCount) throw notFound();
  await logSensitiveAccess(req, 'signature', 'update', id);
  res.json({ ok: true });
});
