import { Router, type Request } from 'express';
import { z } from 'zod';
import { pool, withTransaction, type Db } from '../../db.ts';
import { hasPermission, requirePermission } from '../../http/auth.ts';
import { forbidden, HttpError, notFound } from '../../http/errors.ts';
import { assertCanRecord, assertCanUndo, logSensitiveAccess } from '../tools/access.ts';

export const peopleRouter = Router();
const uuid = z.uuid();

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);

const personBody = z.object({
  name: z.string().trim().min(1, 'Escribe el nombre.').max(120),
  phone: optionalText(30).refine((v) => !v || /^[+\d\s().-]{6,30}$/.test(v), 'Escribe un teléfono válido.'),
  email: optionalText(254).refine((v) => !v || z.email().safeParse(v).success, 'Escribe un correo válido.'),
  location: optionalText(120),
});

const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

/** Pista para distinguir personas sin exponer sus datos: «tel. ···45», «a···@gmail.com». */
function hint(p: { phone_digits: string | null; email: string | null; location: string | null }) {
  const parts: string[] = [];
  if (p.phone_digits) parts.push(`tel. ···${p.phone_digits.slice(-2)}`);
  if (p.email) {
    const [user, domain] = p.email.split('@');
    parts.push(`${user[0]}···@${domain}`);
  }
  if (p.location) parts.push(p.location);
  return parts.join(' · ');
}

const masked = (r: any) => ({ id: r.id, name: r.name, hint: hint(r) });

const full = (r: any) => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  email: r.email,
  location: r.location,
  consentPurpose: r.consent_purpose,
  consentAt: r.consent_at,
  createdAt: r.created_at,
});

/** Posibles duplicados por teléfono o correo. Nunca se fusionan automáticamente. */
async function findDuplicates(db: Db, phone: string | null, email: string | null) {
  const d = digits(phone);
  if (!d && !email) return [];
  const { rows } = await db.query(
    `SELECT id, name, phone_digits, email, location FROM people
      WHERE ($1::text <> '' AND phone_digits = $1) OR ($2::citext IS NOT NULL AND email = $2)
      LIMIT 5`,
    [d, email],
  );
  return rows.map(masked);
}

/**
 * Buscador de la mesa. Quien asiste a una mesa activa puede buscar, pero solo ve el nombre
 * y una pista enmascarada; los datos completos exigen people.view.
 */
peopleRouter.get('/people/search', async (req, res) => {
  const { q, tableId } = z
    .object({ q: z.string().trim().min(2, 'Escribe al menos 2 letras.').max(100), tableId: uuid.optional() })
    .parse(req.query);
  if (!hasPermission(req, 'people.view')) {
    if (!tableId) throw forbidden();
    // El buscador sirve a «Recoger contactos» y a «Firma» (vincular a una persona).
    await assertCanRecord(req, tableId, ['contacts', 'signatures']);
  }
  const d = digits(q);
  const { rows } = await pool.query(
    `SELECT id, name, phone_digits, email, location FROM people
      WHERE name ILIKE '%' || $1 || '%'
         OR (length($2) >= 3 AND phone_digits LIKE '%' || $2 || '%')
         OR email = $1
      ORDER BY lower(name) LIMIT 8`,
    [q, d],
  );
  res.json({ people: rows.map(masked) });
});

/** Registrar a una persona en la mesa: una existente (personId) o una nueva (con consentimiento). */
peopleRouter.post('/tables/:tableId/people', async (req, res) => {
  const tableId = uuid.parse(req.params.tableId);
  // Dos formas: elegir una ficha existente (personId) o crear una nueva. Se validan por separado
  // para que los errores lleguen campo a campo (una unión de esquemas los mezcla).
  const body =
    req.body?.personId !== undefined
      ? z.object({ personId: uuid }).parse(req.body)
      : personBody
          .extend({
            consent: z.literal(true, { error: 'Marca la casilla: la persona tiene que dar su consentimiento.' }),
            consentPurpose: z.string().trim().min(1).max(200).default('Recibir información de UCE'),
            /** true = ya se han revisado los posibles duplicados y es otra persona. */
            confirmNew: z.boolean().default(false),
          })
          .parse(req.body);

  await assertCanRecord(req, tableId, 'contacts');

  const result = await withTransaction(async (db) => {
    let personId: string;
    if ('personId' in body) {
      const p = await db.query('SELECT id FROM people WHERE id = $1', [body.personId]);
      if (!p.rowCount) throw notFound('Esta persona ya no existe.');
      personId = body.personId;
    } else {
      if (!body.confirmNew) {
        const dups = await findDuplicates(db, body.phone, body.email);
        if (dups.length) {
          throw new HttpError(409, 'possible_duplicate', 'Puede que esta persona ya esté registrada.', undefined, {
            candidates: dups,
          });
        }
      }
      const { rows } = await db.query(
        `INSERT INTO people (name, phone, email, location, consent_purpose, created_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [body.name, body.phone, body.email, body.location, body.consentPurpose, req.user!.id],
      );
      personId = rows[0].id;
    }
    const link = await db.query(
      `INSERT INTO table_people (table_id, person_id, created_by) VALUES ($1, $2, $3)
       ON CONFLICT (table_id, person_id) DO NOTHING RETURNING id`,
      [tableId, personId, req.user!.id],
    );
    const name = (await db.query('SELECT name FROM people WHERE id = $1', [personId])).rows[0].name;
    return { personId, name, recordId: link.rows[0]?.id ?? null, alreadyRegistered: !link.rowCount };
  });

  res.status(201).json({
    person: { id: result.personId, name: result.name },
    recordId: result.recordId,
    alreadyRegistered: result.alreadyRegistered,
  });
});

/** Deshacer: quita a la persona de la mesa y, si la ficha se creó en ese registro y no se usa en otra parte, la borra. */
peopleRouter.delete('/table-people/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { rows } = await pool.query('SELECT * FROM table_people WHERE id = $1', [id]);
  if (!rows[0]) throw notFound();
  await assertCanUndo(req, rows[0]);
  await withTransaction(async (db) => {
    await db.query('DELETE FROM table_people WHERE id = $1', [id]);
    await db.query(
      `DELETE FROM people p WHERE p.id = $1 AND p.created_by = $2
          AND p.created_at > now() - interval '1 day'
          AND NOT EXISTS (SELECT 1 FROM table_people WHERE person_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM signature_records WHERE person_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM sales WHERE person_id = p.id)`,
      [rows[0].person_id, req.user!.id],
    );
  });
  res.json({ ok: true });
});

// ---------- Gestión (people.view / people.manage) ----------

peopleRouter.get('/people', requirePermission('people.view'), async (req, res) => {
  const q = z.string().trim().max(100).optional().parse(req.query.q);
  const { rows } = await pool.query(
    `SELECT * FROM people
      WHERE $1::text IS NULL OR name ILIKE '%' || $1 || '%' OR email ILIKE '%' || $1 || '%'
      ORDER BY lower(name) LIMIT 200`,
    [q || null],
  );
  await logSensitiveAccess(req, 'people_list', 'view');
  res.json({ people: rows.map(full) });
});

peopleRouter.get('/people/:id', requirePermission('people.view'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { rows } = await pool.query('SELECT * FROM people WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('Esta persona no existe.');
  const tables = await pool.query(
    `SELECT t.id, t.name, tp.created_at FROM table_people tp JOIN activity_tables t ON t.id = tp.table_id
      WHERE tp.person_id = $1 ORDER BY tp.created_at DESC`,
    [id],
  );
  await logSensitiveAccess(req, 'person', 'view', id);
  // Las firmas NO se muestran aquí: van separadas y con otro permiso (prompt maestro §4.1).
  res.json({
    person: full(rows[0]),
    tables: tables.rows.map((t) => ({ id: t.id, name: t.name, registeredAt: t.created_at })),
  });
});

/** Derecho de acceso: exporta lo que hay de esta persona (sin el contenido de firmas, que exige otro permiso). */
peopleRouter.get('/people/:id/export', requirePermission('people.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { rows } = await pool.query('SELECT * FROM people WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('Esta persona no existe.');
  const [tables, signatures, sales] = await Promise.all([
    pool.query(
      `SELECT t.name, tp.created_at FROM table_people tp JOIN activity_tables t ON t.id = tp.table_id WHERE tp.person_id = $1`,
      [id],
    ),
    pool.query(
      `SELECT c.name AS campaign, r.signature_date, r.collection_method FROM signature_records r
         JOIN signature_campaigns c ON c.id = r.campaign_id WHERE r.person_id = $1`,
      [id],
    ),
    pool.query('SELECT total_cents, created_at FROM sales WHERE person_id = $1', [id]),
  ]);
  await logSensitiveAccess(req, 'person', 'export', id);
  res.json({ person: full(rows[0]), tables: tables.rows, signatures: signatures.rows, sales: sales.rows });
});

/** Derecho de rectificación. */
peopleRouter.patch('/people/:id', requirePermission('people.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const b = personBody.parse(req.body);
  const { rowCount } = await pool.query(
    `UPDATE people SET name = $2, phone = $3, email = $4, location = $5, updated_at = now() WHERE id = $1`,
    [id, b.name, b.phone, b.email, b.location],
  );
  if (!rowCount) throw notFound('Esta persona no existe.');
  await logSensitiveAccess(req, 'person', 'update', id);
  res.json({ ok: true });
});

/** Derecho de supresión: borra la ficha; firmas y ventas quedan sin persona asociada. */
peopleRouter.delete('/people/:id', requirePermission('people.manage'), async (req: Request, res) => {
  const id = uuid.parse(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM people WHERE id = $1', [id]);
  if (!rowCount) throw notFound('Esta persona no existe.');
  await logSensitiveAccess(req, 'person', 'delete', id);
  res.json({ ok: true });
});
