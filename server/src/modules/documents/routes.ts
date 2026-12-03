import express, { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db.ts';
import { requirePermission } from '../../http/auth.ts';
import { badRequest, notFound } from '../../http/errors.ts';
import { logSecurity } from '../security/log.ts';
import { detectImageType } from '../geo/external.ts';

/**
 * Biblioteca: publicaciones, carteles, modelos de documentos, material gráfico y formación.
 * La ve cualquier usuario con sesión; la gestiona documents.manage.
 * Cada documento es un enlace, un fichero (PDF o imagen) o ambos.
 */
export const documentsRouter = Router();
const uuid = z.uuid();

export const DOCUMENT_CATEGORIES = ['publications', 'posters', 'templates', 'graphics', 'training', 'other'] as const;
const MAX_FILE_BYTES = 10_000_000;

const documentBody = z.object({
  title: z.string().trim().min(1, 'Escribe el título.').max(160),
  description: z.string().trim().max(2000).default(''),
  category: z.enum(DOCUMENT_CATEGORIES, { error: 'Elige una categoría.' }),
  url: z
    .string()
    .trim()
    .max(1000)
    .nullable()
    .default(null)
    .transform((v) => v || null)
    .refine((v) => !v || /^https?:\/\/[^\s]+$/i.test(v), 'Escribe un enlace que empiece por https://'),
});

const SELECT_DOCUMENT = `
  SELECT d.*, f.file_name, f.content_type, f.size_bytes, f.updated_at AS file_at
    FROM documents d LEFT JOIN document_files f ON f.document_id = d.id`;

const documentApi = (r: any) => ({
  id: r.id,
  title: r.title,
  description: r.description,
  category: r.category,
  url: r.url,
  file: r.file_name
    ? {
        name: r.file_name,
        contentType: r.content_type,
        size: r.size_bytes,
        url: `/api/documents/${r.id}/file?v=${new Date(r.file_at).getTime()}`,
      }
    : null,
  updatedAt: r.updated_at,
});

async function getDocument(id: string) {
  const { rows } = await pool.query(`${SELECT_DOCUMENT} WHERE d.id = $1`, [id]);
  if (!rows[0]) throw notFound('Este documento no existe.');
  return documentApi(rows[0]);
}

documentsRouter.get('/documents', async (req, res) => {
  const { q, category } = z
    .object({ q: z.string().trim().max(100).optional(), category: z.enum(DOCUMENT_CATEGORIES).optional() })
    .parse(req.query);
  const { rows } = await pool.query(
    `${SELECT_DOCUMENT}
      WHERE ($1::text IS NULL OR d.title ILIKE '%' || $1 || '%' OR d.description ILIKE '%' || $1 || '%')
        AND ($2::text IS NULL OR d.category = $2)
      ORDER BY d.category, lower(d.title) LIMIT 500`,
    [q || null, category ?? null],
  );
  res.json({ documents: rows.map(documentApi) });
});

documentsRouter.get('/documents/:id', async (req, res) => {
  res.json({ document: await getDocument(uuid.parse(req.params.id)) });
});

documentsRouter.post('/documents', requirePermission('documents.manage'), async (req, res) => {
  const b = documentBody.parse(req.body);
  const { rows } = await pool.query(
    `INSERT INTO documents (title, description, category, url, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [b.title, b.description, b.category, b.url, req.user!.id],
  );
  await logSecurity({ type: 'document_created', targetId: rows[0].id }, req);
  res.status(201).json({ document: await getDocument(rows[0].id) });
});

documentsRouter.put('/documents/:id', requirePermission('documents.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const b = documentBody.parse(req.body);
  const { rowCount } = await pool.query(
    `UPDATE documents SET title = $2, description = $3, category = $4, url = $5, updated_at = now() WHERE id = $1`,
    [id, b.title, b.description, b.category, b.url],
  );
  if (!rowCount) throw notFound('Este documento no existe.');
  await logSecurity({ type: 'document_changed', targetId: id }, req);
  res.json({ document: await getDocument(id) });
});

documentsRouter.delete('/documents/:id', requirePermission('documents.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { rows } = await pool.query('DELETE FROM documents WHERE id = $1 RETURNING title', [id]);
  if (!rows[0]) throw notFound('Este documento no existe.');
  await logSecurity({ type: 'document_deleted', severity: 'warning', targetId: id, metadata: { title: rows[0].title } }, req);
  res.json({ ok: true });
});

const isPdf = (b: Buffer) => b.length > 5 && b.subarray(0, 5).toString('ascii') === '%PDF-';

/** Sube el fichero como binario. El tipo real se comprueba por sus primeros bytes, no por la cabecera. */
documentsRouter.put(
  '/documents/:id/file',
  requirePermission('documents.manage'),
  express.raw({ type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], limit: MAX_FILE_BYTES }),
  async (req, res) => {
    const id = uuid.parse(req.params.id);
    const name = z
      .string()
      .trim()
      .min(1)
      .max(200)
      .catch('documento')
      .parse(req.query.name)
      // Sin rutas ni caracteres de control: solo el nombre.
      .replace(/[\\/\u0000-\u001f"]/g, '_');
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const contentType = isPdf(bytes) ? 'application/pdf' : detectImageType(bytes);
    if (!contentType) throw badRequest('El fichero tiene que ser PDF, JPG, PNG o WebP (máximo 10 MB).');
    const exists = await pool.query('SELECT 1 FROM documents WHERE id = $1', [id]);
    if (!exists.rowCount) throw notFound('Este documento no existe.');
    await pool.query(
      `INSERT INTO document_files (document_id, file_name, content_type, size_bytes, bytes, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (document_id) DO UPDATE
         SET file_name = $2, content_type = $3, size_bytes = $4, bytes = $5, updated_by = $6, updated_at = now()`,
      [id, name, contentType, bytes.length, bytes, req.user!.id],
    );
    await logSecurity({ type: 'document_file_changed', targetId: id }, req);
    res.json({ document: await getDocument(id) });
  },
);

documentsRouter.delete('/documents/:id/file', requirePermission('documents.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  await pool.query('DELETE FROM document_files WHERE document_id = $1', [id]);
  res.json({ document: await getDocument(id) });
});

/** Descarga. Los PDF se descargan (no se abren en la app); las imágenes se pueden ver. */
documentsRouter.get('/documents/:id/file', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { rows } = await pool.query('SELECT file_name, content_type, bytes FROM document_files WHERE document_id = $1', [id]);
  if (!rows[0]) throw notFound();
  const disposition = rows[0].content_type === 'application/pdf' ? 'attachment' : 'inline';
  res
    .set('Cache-Control', 'private, max-age=3600')
    .set('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(rows[0].file_name)}`)
    .type(rows[0].content_type)
    .send(rows[0].bytes);
});
