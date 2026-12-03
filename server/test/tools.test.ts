import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { pool } from '../src/db.ts';
import { HOUR, iso, tableInput, userWithRoles, useTestApp, withSignatures } from './helpers.ts';

useTestApp();

/** Mesa activa con un asistente listo para registrar. */
async function activeTableWithAttendee(over: Record<string, unknown> = {}) {
  const creator = await userWithRoles(['registered', 'table_creator'], 'Creadora');
  const table = (await creator.client.post('/tables', tableInput(over))).body.table;
  const worker = await userWithRoles(['registered', 'affiliate'], 'Voluntaria');
  await worker.client.post(`/tables/${table.id}/attend`);
  return { creator, worker, table };
}

async function enableSignatures() {
  await pool.query(`UPDATE feature_flags SET enabled = true WHERE key = 'signatures_enabled'`);
}

describe('Herramientas: quién puede registrar', () => {
  test('quien no asiste no puede registrar', async () => {
    const { table } = await activeTableWithAttendee();
    const outsider = await userWithRoles(['registered', 'affiliate'], 'Fuera');
    const res = await outsider.client.post(`/tables/${table.id}/propaganda`, { materialType: 'flyers', quantity: 5 });
    assert.equal(res.status, 403);
  });

  test('en una mesa próxima no se registra actividad', async () => {
    const { worker, table } = await activeTableWithAttendee({ startsAt: iso(HOUR), endsAt: iso(2 * HOUR) });
    const res = await worker.client.post(`/tables/${table.id}/propaganda`, { materialType: 'flyers', quantity: 5 });
    assert.equal(res.body.error.code, 'table_not_active');
  });
});

describe('Personas', () => {
  test('crear persona exige consentimiento y la registra en la mesa', async () => {
    const { worker, table } = await activeTableWithAttendee();
    const noConsent = await worker.client.post(`/tables/${table.id}/people`, { name: 'Ana' });
    assert.equal(noConsent.status, 400);
    assert.ok(noConsent.body.error.fields.consent, 'el error llega en el campo consent para poder mostrarlo');

    const ok = await worker.client.post(`/tables/${table.id}/people`, { name: 'Ana López', phone: '600 11 22 33', consent: true });
    assert.equal(ok.status, 201);
    const t = (await worker.client.get(`/tables/${table.id}`)).body.table;
    assert.equal(t.summary.people, 1);
  });

  test('detecta posibles duplicados por teléfono y nunca fusiona sola', async () => {
    const { worker, table } = await activeTableWithAttendee();
    await worker.client.post(`/tables/${table.id}/people`, { name: 'Ana López', phone: '600112233', consent: true });

    const dup = await worker.client.post(`/tables/${table.id}/people`, { name: 'Ana L.', phone: '+34 600 11 22 33'.replace('+34 ', ''), consent: true });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'possible_duplicate');
    assert.equal(dup.body.error.candidates.length, 1);
    assert.match(dup.body.error.candidates[0].hint, /···33/);
    assert.ok(!JSON.stringify(dup.body).includes('600112233'), 'el teléfono completo no se expone');

    const forced = await worker.client.post(`/tables/${table.id}/people`, { name: 'Ana L.', phone: '600112233', consent: true, confirmNew: true });
    assert.equal(forced.status, 201);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM people');
    assert.equal(rows[0].n, 2, 'dos fichas: no se fusionan');
  });

  test('el buscador de la mesa enmascara los datos de contacto', async () => {
    const { worker, table } = await activeTableWithAttendee();
    await worker.client.post(`/tables/${table.id}/people`, { name: 'Bea Ruiz', email: 'bea.ruiz@example.org', consent: true });
    const res = await worker.client.get(`/people/search?q=bea&tableId=${table.id}`);
    assert.equal(res.body.people.length, 1);
    assert.equal(res.body.people[0].hint, 'b···@example.org');
    assert.equal(res.body.people[0].email, undefined);
  });

  test('sin estar en una mesa no se puede buscar; sin people.view no se ve la ficha', async () => {
    const user = await userWithRoles(['registered']);
    assert.equal((await user.client.get('/people/search?q=ana')).status, 403);
    assert.equal((await user.client.get('/people')).status, 403);
  });

  test('ver una ficha queda registrado; suprimir la borra', async () => {
    const { worker, table } = await activeTableWithAttendee();
    const p = (await worker.client.post(`/tables/${table.id}/people`, { name: 'Carla', consent: true })).body.person;
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    assert.equal((await admin.client.get(`/people/${p.id}`)).status, 200);
    const log = await pool.query(`SELECT 1 FROM sensitive_access_log WHERE resource = 'person' AND action = 'view'`);
    assert.equal(log.rowCount, 1);
    assert.equal((await admin.client.del(`/people/${p.id}`)).status, 200);
    assert.equal((await admin.client.get(`/people/${p.id}`)).status, 404);
  });

  test('deshacer quita a la persona de la mesa y borra la ficha recién creada', async () => {
    const { worker, table } = await activeTableWithAttendee();
    const r = (await worker.client.post(`/tables/${table.id}/people`, { name: 'Dani', consent: true })).body;
    assert.equal((await worker.client.del(`/table-people/${r.recordId}`)).status, 200);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM people');
    assert.equal(rows[0].n, 0);
  });
});

describe('Firmas', () => {
  async function campaign(admin: Awaited<ReturnType<typeof userWithRoles>>) {
    const res = await admin.client.post('/campaigns', {
      name: 'ILP de prueba',
      formSchema: [
        { key: 'nombre', label: 'Nombre y apellidos', type: 'text', required: true },
        { key: 'municipio', label: 'Municipio', type: 'text' },
        { key: 'acepta', label: 'Acepta', type: 'checkbox', required: true },
      ],
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.campaign;
  }

  test('desactivadas por defecto: el servidor lo bloquea', async () => {
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const c = await campaign(admin);
    const { worker, table } = await activeTableWithAttendee({ functions: withSignatures(c.id) });
    const res = await worker.client.post(`/tables/${table.id}/signatures`, { campaignId: c.id, method: 'digital', data: {} });
    assert.equal(res.body.error.code, 'feature_disabled');
  });

  test('se guardan cifradas, separadas y validadas contra el formulario', async () => {
    await enableSignatures();
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const c = await campaign(admin);
    const { worker, table } = await activeTableWithAttendee({ functions: withSignatures(c.id) });

    const missing = await worker.client.post(`/tables/${table.id}/signatures`, { campaignId: c.id, method: 'digital', data: {} });
    assert.equal(missing.status, 400);
    assert.ok(missing.body.error.fields['data.nombre']);
    assert.ok(missing.body.error.fields['data.acepta']);

    const ok = await worker.client.post(`/tables/${table.id}/signatures`, {
      campaignId: c.id,
      method: 'physical',
      data: { nombre: 'Elena Gómez', municipio: 'Valencia', acepta: true, extra: 'se descarta' },
    });
    assert.equal(ok.status, 201);

    const raw = await pool.query('SELECT ciphertext FROM signature_form_data');
    assert.ok(!raw.rows[0].ciphertext.toString('utf8').includes('Elena'), 'el contenido está cifrado en la BD');

    const detail = await admin.client.get(`/signatures/${ok.body.id}`);
    assert.deepEqual(detail.body.signature.data, { nombre: 'Elena Gómez', municipio: 'Valencia', acepta: true });
    const log = await pool.query(`SELECT 1 FROM sensitive_access_log WHERE resource = 'signature'`);
    assert.equal(log.rowCount, 1);

    const t = (await worker.client.get(`/tables/${table.id}`)).body.table;
    assert.equal(t.summary.signatures, 1);
  });

  test('rechaza DNI/NIE completos', async () => {
    await enableSignatures();
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const c = await campaign(admin);
    const { worker, table } = await activeTableWithAttendee({ functions: withSignatures(c.id) });
    for (const id of ['12345678Z', 'X1234567L', '12345678-z']) {
      const res = await worker.client.post(`/tables/${table.id}/signatures`, {
        campaignId: c.id,
        method: 'digital',
        data: { nombre: `Fulano ${id}`, acepta: true },
      });
      assert.equal(res.status, 400, id);
      assert.match(res.body.error.fields['data.nombre'], /DNI/);
    }
  });

  test('un asistente no puede leer firmas', async () => {
    await enableSignatures();
    const { worker } = await activeTableWithAttendee();
    assert.equal((await worker.client.get('/signatures')).status, 403);
  });

  test('activar el interruptor exige settings.manage y queda registrado', async () => {
    const user = await userWithRoles(['registered']);
    assert.equal((await user.client.put('/settings/flags/signatures_enabled', { enabled: true })).status, 403);
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    assert.equal((await admin.client.put('/settings/flags/signatures_enabled', { enabled: true })).status, 200);
    assert.equal((await user.client.get('/settings/flags')).body.flags.signatures_enabled, true);
    const log = await pool.query(`SELECT 1 FROM security_log WHERE event_type = 'feature_flag_changed'`);
    assert.equal(log.rowCount, 1);
  });
});

describe('Ventas y propaganda', () => {
  async function catalog() {
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const p1 = (await admin.client.post('/products', { name: 'Periódico', category: 'publications', priceCents: 150 })).body.product;
    const p2 = (await admin.client.post('/products', { name: 'Chapa', category: 'souvenirs', priceCents: 100 })).body.product;
    return { admin, p1, p2 };
  }

  test('venta con total calculado y precio histórico por línea', async () => {
    const { admin, p1, p2 } = await catalog();
    const { worker, table } = await activeTableWithAttendee();
    const sale = await worker.client.post(`/tables/${table.id}/sales`, {
      items: [
        { productId: p1.id, quantity: 2 },
        { productId: p2.id, quantity: 3 },
      ],
    });
    assert.equal(sale.status, 201);

    // Cambiar el catálogo no altera la venta pasada.
    await admin.client.put(`/products/${p1.id}`, { name: 'Periódico', category: 'publications', priceCents: 999 });
    const { rows } = await pool.query('SELECT unit_price_cents FROM sale_items WHERE product_id = $1', [p1.id]);
    assert.equal(rows[0].unit_price_cents, 150);

    const s = (await worker.client.get(`/tables/${table.id}`)).body.table.summary;
    assert.equal(s.sales, 1);
    assert.equal(s.units, 5);
    assert.equal(s.revenueCents, 600);
  });

  test('el total es editable', async () => {
    const { p1 } = await catalog();
    const { worker, table } = await activeTableWithAttendee();
    await worker.client.post(`/tables/${table.id}/sales`, { items: [{ productId: p1.id, quantity: 1 }], totalCents: 200 });
    assert.equal((await worker.client.get(`/tables/${table.id}`)).body.table.summary.revenueCents, 200);
  });

  test('un producto inactivo no se puede vender', async () => {
    const { admin, p1 } = await catalog();
    await admin.client.put(`/products/${p1.id}`, { name: 'Periódico', category: 'publications', priceCents: 150, active: false });
    const { worker, table } = await activeTableWithAttendee();
    const res = await worker.client.post(`/tables/${table.id}/sales`, { items: [{ productId: p1.id, quantity: 1 }] });
    assert.equal(res.status, 400);
  });

  test('solo sales.manage gestiona el catálogo', async () => {
    const user = await userWithRoles(['registered']);
    assert.equal((await user.client.post('/products', { name: 'X', category: 'souvenirs', priceCents: 1 })).status, 403);
  });

  test('propaganda suma material y se puede deshacer solo por su autor', async () => {
    const { worker, table, creator } = await activeTableWithAttendee();
    const r = await worker.client.post(`/tables/${table.id}/propaganda`, { materialType: 'flyers', quantity: 40 });
    await worker.client.post(`/tables/${table.id}/propaganda`, { materialType: 'stickers', quantity: 10 });
    assert.equal((await worker.client.get(`/tables/${table.id}`)).body.table.summary.material, 50);

    assert.equal((await creator.client.del(`/propaganda/${r.body.id}`)).status, 403);
    assert.equal((await worker.client.del(`/propaganda/${r.body.id}`)).status, 200);
    assert.equal((await worker.client.get(`/tables/${table.id}`)).body.table.summary.material, 10);
  });

  test('tras finalizar la mesa ya no se puede deshacer', async () => {
    const { worker, table, creator } = await activeTableWithAttendee();
    const r = await worker.client.post(`/tables/${table.id}/propaganda`, { materialType: 'flyers', quantity: 1 });
    await creator.client.post(`/tables/${table.id}/finish`);
    assert.equal((await worker.client.del(`/propaganda/${r.body.id}`)).body.error.code, 'table_not_active');
  });
});
