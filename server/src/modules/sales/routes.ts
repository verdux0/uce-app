import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.ts';
import { hasPermission, requirePermission } from '../../http/auth.ts';
import { badRequest, notFound } from '../../http/errors.ts';
import { logSecurity } from '../security/log.ts';
import { assertCanRecord, assertCanUndo } from '../tools/access.ts';

export const salesRouter = Router();
const uuid = z.uuid();

const productBody = z.object({
  name: z.string().trim().min(1, 'Escribe el nombre.').max(120),
  category: z.enum(['publications', 'souvenirs', 'electoral_packs'], { error: 'Elige una categoría.' }),
  subcategory: z.string().trim().max(60).default(''),
  description: z.string().trim().max(1000).default(''),
  priceCents: z.number().int('Precio no válido.').min(0, 'El precio no puede ser negativo.').max(1_000_000),
  active: z.boolean().default(true),
});

const productApi = (r: any) => ({
  id: r.id,
  name: r.name,
  category: r.category,
  subcategory: r.subcategory,
  description: r.description,
  priceCents: r.price_cents,
  active: r.active,
});

// ---------- Catálogo ----------

salesRouter.get('/products', async (req, res) => {
  const all = req.query.all === '1' && hasPermission(req, 'sales.manage');
  const { rows } = await pool.query(
    `SELECT * FROM products WHERE $1 OR active ORDER BY category, subcategory, name`,
    [all],
  );
  res.json({ products: rows.map(productApi) });
});

salesRouter.post('/products', requirePermission('sales.manage'), async (req, res) => {
  const b = productBody.parse(req.body);
  const { rows } = await pool.query(
    `INSERT INTO products (name, category, subcategory, description, price_cents, active)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [b.name, b.category, b.subcategory, b.description, b.priceCents, b.active],
  );
  await logSecurity({ type: 'product_created', targetId: rows[0].id }, req);
  res.status(201).json({ product: productApi(rows[0]) });
});

salesRouter.put('/products/:id', requirePermission('sales.manage'), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const b = productBody.parse(req.body);
  const { rows } = await pool.query(
    `UPDATE products SET name = $2, category = $3, subcategory = $4, description = $5, price_cents = $6,
            active = $7, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [id, b.name, b.category, b.subcategory, b.description, b.priceCents, b.active],
  );
  if (!rows[0]) throw notFound('Este producto no existe.');
  await logSecurity({ type: 'product_changed', targetId: id }, req);
  res.json({ product: productApi(rows[0]) });
});

// ---------- Ventas en la mesa ----------

salesRouter.post('/tables/:tableId/sales', async (req, res) => {
  const tableId = uuid.parse(req.params.tableId);
  const b = z
    .object({
      items: z
        .array(z.object({ productId: uuid, quantity: z.number().int().min(1).max(1000) }))
        .min(1, 'Añade al menos un producto.')
        .max(50),
      /** Total editable (p. ej. un descuento o un redondeo). Si no llega, se calcula. */
      totalCents: z.number().int().min(0).max(10_000_000).nullable().default(null),
      personId: uuid.nullable().default(null),
    })
    .parse(req.body);

  await assertCanRecord(req, tableId, 'sales');

  const ids = [...new Set(b.items.map((i) => i.productId))];
  if (ids.length !== b.items.length) throw badRequest('Hay un producto repetido.');

  const id = await withTransaction(async (db) => {
    const { rows: products } = await db.query(
      'SELECT id, price_cents FROM products WHERE id = ANY($1) AND active',
      [ids],
    );
    if (products.length !== ids.length) throw badRequest('Algún producto ya no está a la venta. Recarga la página.');
    const price = new Map(products.map((p) => [p.id as string, p.price_cents as number]));
    const computed = b.items.reduce((sum, i) => sum + price.get(i.productId)! * i.quantity, 0);

    const { rows } = await db.query(
      `INSERT INTO sales (table_id, person_id, total_cents, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
      [tableId, b.personId, b.totalCents ?? computed, req.user!.id],
    );
    for (const i of b.items) {
      await db.query(
        'INSERT INTO sale_items (sale_id, product_id, quantity, unit_price_cents) VALUES ($1, $2, $3, $4)',
        [rows[0].id, i.productId, i.quantity, price.get(i.productId)],
      );
    }
    return rows[0].id as string;
  });
  res.status(201).json({ id });
});

salesRouter.delete('/sales/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { rows } = await pool.query('SELECT created_by, table_id FROM sales WHERE id = $1', [id]);
  if (!rows[0]) throw notFound();
  await assertCanUndo(req, rows[0]);
  await pool.query('DELETE FROM sales WHERE id = $1', [id]);
  res.json({ ok: true });
});

// ---------- Propaganda ----------

salesRouter.post('/tables/:tableId/propaganda', async (req, res) => {
  const tableId = uuid.parse(req.params.tableId);
  const b = z
    .object({
      materialType: z.enum(['stickers', 'flyers', 'posters', 'informative', 'other'], { error: 'Elige el material.' }),
      quantity: z.number({ error: 'Indica la cantidad.' }).int().min(1, 'Al menos 1.').max(100_000),
    })
    .parse(req.body);
  await assertCanRecord(req, tableId, 'propaganda');
  const { rows } = await pool.query(
    `INSERT INTO propaganda_records (table_id, material_type, quantity, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
    [tableId, b.materialType, b.quantity, req.user!.id],
  );
  res.status(201).json({ id: rows[0].id });
});

salesRouter.delete('/propaganda/:id', async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { rows } = await pool.query('SELECT created_by, table_id FROM propaganda_records WHERE id = $1', [id]);
  if (!rows[0]) throw notFound();
  await assertCanUndo(req, rows[0]);
  await pool.query('DELETE FROM propaganda_records WHERE id = $1', [id]);
  res.json({ ok: true });
});
