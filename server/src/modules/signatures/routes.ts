import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.ts';
import { hasPermission, requirePermission } from '../../http/auth.ts';
import { decryptJson, encryptJson } from '../../http/crypto.ts';
import { badRequest, notFound } from '../../http/errors.ts';
import { logSecurity } from '../security/log.ts';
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

const campaignBody = z.object({
  name: z.string().trim().min(1, 'Escribe el nombre de la campaña.').max(120),
  description: z.string().trim().max(2000).default(''),
  status: z.enum(['active', 'closed']).default('active'),
  formSchema: z
    .array(formField)
    .max(20, 'Máximo 20 campos: pide solo los datos necesarios.')
    .refine((f) => new Set(f.map((x) => x.key)).size === f.length, 'Hay dos campos con la misma clave.'),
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

const campaignApi = (r: any) => ({
  id: r.id,
  name: r.name,
  description: r.description,
  status: r.status,
  formSchema: r.form_schema,
  signatureCount: r.signature_count ?? 0,
  createdAt: r.created_at,
});

signaturesRouter.get('/campaigns', async (req, res) => {
  const manager = hasPermission(req, 'signatures.manage');
  if (!manager) await assertEnabled('signatures_enabled');
  const { rows } = await pool.query(
    `SELECT c.*, (SELECT count(*)::int FROM signature_records r WHERE r.campaign_id = c.id) AS signature_count
       FROM signature_campaigns c
      WHERE $1 OR c.status = 'active'
      ORDER BY c.status, c.created_at DESC`,
    [manager],
  );
  res.json({ campaigns: rows.map(campaignApi) });
});

signaturesRouter.post('/campaigns', requirePermission('signatures.manage'), async (req, res) => {
  const b = campaignBody.parse(req.body);
  const { rows } = await pool.query(
    `INSERT INTO signature_campaigns (name, description, status, form_schema, created_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [b.name, b.description, b.status, JSON.stringify(b.formSchema), req.user!.id],
  );
  await logSecurity({ type: 'campaign_created', targetId: rows[0].id }, req);
  res.status(201).json({ campaign: campaignApi(rows[0]) });
});

signaturesRouter.put('/campaigns/:id', requirePermission('signatures.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const b = campaignBody.parse(req.body);
  const { rows } = await pool.query(
    `UPDATE signature_campaigns SET name = $2, description = $3, status = $4, form_schema = $5
      WHERE id = $1 RETURNING *`,
    [id, b.name, b.description, b.status, JSON.stringify(b.formSchema)],
  );
  if (!rows[0]) throw notFound('Esta campaña no existe.');
  await logSecurity({ type: 'campaign_changed', targetId: id }, req);
  res.json({ campaign: campaignApi(rows[0]) });
});

// ---------- Registros de firma ----------

signaturesRouter.post('/tables/:tableId/signatures', async (req, res) => {
  const tableId = uuid.parse(req.params.tableId);
  const b = z
    .object({
      campaignId: uuid,
      personId: uuid.nullable().default(null),
      method: z.enum(['physical', 'digital']),
      data: z.record(z.string(), z.unknown()).default({}),
    })
    .parse(req.body);

  await assertEnabled('signatures_enabled');
  await assertCanRecord(req, tableId);

  const id = await withTransaction(async (db) => {
    const c = await db.query(`SELECT form_schema, status FROM signature_campaigns WHERE id = $1`, [b.campaignId]);
    if (!c.rows[0]) throw notFound('Esta campaña no existe.');
    if (c.rows[0].status !== 'active') throw badRequest('Esta campaña está cerrada.');
    if (b.personId) {
      const p = await db.query('SELECT 1 FROM people WHERE id = $1', [b.personId]);
      if (!p.rowCount) throw notFound('Esta persona ya no existe.');
    }
    const data = validateFormData(c.rows[0].form_schema, b.data);

    const { rows } = await db.query(
      `INSERT INTO signature_records (campaign_id, table_id, person_id, collection_method, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [b.campaignId, tableId, b.personId, b.method, req.user!.id],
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

/** Listado SIN el contenido del formulario. */
signaturesRouter.get('/signatures', requirePermission('signatures.view'), async (req, res) => {
  await assertEnabled('signatures_enabled');
  const { campaignId } = z.object({ campaignId: uuid.optional() }).parse(req.query);
  const { rows } = await pool.query(
    `SELECT r.id, r.signature_date, r.collection_method, r.review_status, r.created_at,
            c.name AS campaign_name, t.name AS table_name, (r.person_id IS NOT NULL) AS has_person
       FROM signature_records r
       JOIN signature_campaigns c ON c.id = r.campaign_id
       LEFT JOIN activity_tables t ON t.id = r.table_id
      WHERE $1::uuid IS NULL OR r.campaign_id = $1
      ORDER BY r.created_at DESC LIMIT 500`,
    [campaignId ?? null],
  );
  res.json({
    signatures: rows.map((r) => ({
      id: r.id,
      campaignName: r.campaign_name,
      tableName: r.table_name,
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
