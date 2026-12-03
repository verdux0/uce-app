import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { pool } from '../src/db.ts';
import { baseUrl, BASIC_FUNCTIONS, HOUR, iso, tableInput, userWithRoles, useTestApp, withSignatures } from './helpers.ts';

useTestApp();

const admin = () => userWithRoles(['registered', 'admin'], 'Admin');
const militant = (name = 'Militante') => userWithRoles(['registered', 'affiliate'], name);

async function campaign(name = 'Campaña', extra: Record<string, unknown> = {}) {
  const a = await admin();
  const res = await a.client.post('/campaigns', { name, formSchema: [], ...extra });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.campaign;
}

describe('Permisos de Mesas', () => {
  test('sin «ver mesas» no se accede por la API: ni lista, ni ficha, ni herramientas', async () => {
    const creator = await userWithRoles(['registered', 'table_creator'], 'Creadora');
    const table = (await creator.client.post('/tables', tableInput())).body.table;
    const user = await userWithRoles(['registered']);
    assert.equal((await user.client.get('/tables')).status, 403);
    assert.equal((await user.client.get(`/tables/${table.id}`)).status, 403);
    assert.equal((await user.client.post(`/tables/${table.id}/attend`)).status, 403);
    assert.equal((await user.client.post(`/tables/${table.id}/propaganda`, { materialType: 'flyers', quantity: 1 })).status, 403);
    assert.equal((await user.client.get(`/people/search?q=ana&tableId=${table.id}`)).status, 403);
    const denied = await pool.query(`SELECT count(*)::int AS n FROM security_log WHERE event_type = 'access_denied'`);
    assert.ok(denied.rows[0].n >= 4, 'los accesos denegados quedan registrados');
  });

  test('un militante ve las mesas; editar exige el permiso de editar', async () => {
    const creator = await userWithRoles(['registered', 'table_creator'], 'Creadora');
    const table = (await creator.client.post('/tables', tableInput())).body.table;
    const m = await militant();
    const res = await m.client.get(`/tables/${table.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.table.can.edit, false);
    assert.equal((await m.client.put(`/tables/${table.id}`, tableInput({ name: 'X' }))).status, 403);
    assert.equal((await m.client.post('/tables', tableInput())).status, 403);
  });
});

describe('Funciones de la mesa', () => {
  test('la mesa devuelve solo las funciones activadas', async () => {
    const creator = await userWithRoles(['registered', 'table_creator']);
    const res = await creator.client.post('/tables', tableInput({ functions: [{ key: 'sales' }] }));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(res.body.table.functions.map((f: any) => f.key), ['sales']);
    const catalog = await creator.client.get('/tables/functions');
    assert.deepEqual(catalog.body.functions.map((f: any) => f.key), ['signatures', 'contacts', 'sales', 'propaganda']);
  });

  test('no se puede crear una mesa que recoge firmas sin campaña', async () => {
    const creator = await userWithRoles(['registered', 'table_creator']);
    const res = await creator.client.post('/tables', tableInput({ functions: [{ key: 'signatures' }] }));
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.campaignId);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM activity_tables');
    assert.equal(rows[0].n, 0, 'no se crea nada (transacción)');
  });

  test('la base de datos también lo impide (trigger)', async () => {
    const creator = await userWithRoles(['registered', 'table_creator']);
    const table = (await creator.client.post('/tables', tableInput())).body.table;
    await assert.rejects(
      pool.query(`INSERT INTO activity_table_functions (table_id, function_key) VALUES ($1, 'signatures')`, [table.id]),
      /necesita una campaña/,
    );
  });

  test('una función desactivada no se puede usar aunque se llame a la API', async () => {
    const creator = await userWithRoles(['registered', 'table_creator']);
    const table = (await creator.client.post('/tables', tableInput({ functions: [{ key: 'contacts' }] }))).body.table;
    const m = await militant();
    await m.client.post(`/tables/${table.id}/attend`);
    const res = await m.client.post(`/tables/${table.id}/propaganda`, { materialType: 'flyers', quantity: 1 });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'function_disabled');
  });

  test('editar sin «functions» mantiene las que había; con ellas, las sustituye', async () => {
    const c = await campaign();
    const creator = await userWithRoles(['registered', 'table_creator']);
    const table = (await creator.client.post('/tables', tableInput({ functions: withSignatures(c.id) }))).body.table;
    const { functions: _omit, ...withoutFunctions } = tableInput({ name: 'Renombrada' });
    const kept = await creator.client.put(`/tables/${table.id}`, withoutFunctions);
    assert.equal(kept.body.table.functions.length, 4);
    assert.equal(kept.body.table.functions.find((f: any) => f.key === 'signatures').campaign.id, c.id);

    const changed = await creator.client.put(`/tables/${table.id}`, tableInput({ functions: [{ key: 'contacts' }] }));
    assert.deepEqual(changed.body.table.functions.map((f: any) => f.key), ['contacts']);
  });

  test('no se puede asociar una campaña cerrada', async () => {
    const c = await campaign('Cerrada', { status: 'closed' });
    const creator = await userWithRoles(['registered', 'table_creator']);
    const res = await creator.client.post('/tables', tableInput({ functions: withSignatures(c.id) }));
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.campaignId);
  });
});

describe('Registro de actividad: mesa, usuario y fecha', () => {
  test('las firmas usan la campaña de la mesa y la campaña ve todas, vengan de la mesa que vengan', async () => {
    await pool.query(`UPDATE feature_flags SET enabled = true WHERE key = 'signatures_enabled'`);
    const c = await campaign('ILP', { goal: 1000 });
    assert.equal(c.goal, 1000);
    const other = await campaign('Otra');
    const creator = await userWithRoles(['registered', 'table_creator'], 'Creadora');
    const t1 = (await creator.client.post('/tables', tableInput({ name: 'Mesa 1', functions: withSignatures(c.id) }))).body.table;
    const t2 = (await creator.client.post('/tables', tableInput({ name: 'Mesa 2', functions: withSignatures(c.id) }))).body.table;
    const m = await militant('Laura');
    for (const t of [t1, t2]) {
      await m.client.post(`/tables/${t.id}/attend`);
      const ok = await m.client.post(`/tables/${t.id}/signatures`, { method: 'physical', data: {} });
      assert.equal(ok.status, 201, JSON.stringify(ok.body));
    }
    // Otra campaña distinta de la de la mesa: rechazada.
    const wrong = await m.client.post(`/tables/${t1.id}/signatures`, { campaignId: other.id, method: 'physical', data: {} });
    assert.equal(wrong.status, 400);

    const a = await admin();
    const list = await a.client.get(`/signatures?campaignId=${c.id}`);
    assert.equal(list.body.total, 2);
    assert.deepEqual(list.body.signatures.map((s: any) => s.tableName).sort(), ['Mesa 1', 'Mesa 2']);
    assert.ok(list.body.signatures.every((s: any) => s.createdByName === 'Laura' && s.createdAt));
  });
});

describe('Eventos', () => {
  const event = (over: Record<string, unknown> = {}) => ({
    title: 'Asamblea de barrio',
    category: 'assembly',
    startsAt: iso(24 * HOUR),
    place: 'Local de la asociación',
    description: 'Orden del día…',
    ...over,
  });

  test('crear exige events.create; cualquiera con sesión los ve', async () => {
    const user = await userWithRoles(['registered']);
    assert.equal((await user.client.post('/events', event())).status, 403);
    const a = await admin();
    const created = await a.client.post('/events', event());
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.event.categoryName, 'Asambleas');
    const list = await user.client.get('/events');
    assert.equal(list.body.events.length, 1);
    assert.equal(list.body.events[0].can.edit, false);
    assert.equal((await user.client.put(`/events/${created.body.event.id}`, event())).status, 403);
    assert.equal((await user.client.del(`/events/${created.body.event.id}`)).status, 403);
  });

  test('categoría válida y fin posterior al inicio', async () => {
    const a = await admin();
    const bad = await a.client.post('/events', event({ category: 'nope' }));
    assert.equal(bad.status, 400);
    assert.ok(bad.body.error.fields.category);
    const ends = await a.client.post('/events', event({ endsAt: iso(HOUR) }));
    assert.ok(ends.body.error.fields.endsAt);
  });

  test('filtra por categoría y separa próximos del historial', async () => {
    const a = await admin();
    await a.client.post('/events', event());
    await a.client.post('/events', event({ title: 'Charla', category: 'talk' }));
    await a.client.post('/events', event({ title: 'Pasada', startsAt: iso(-48 * HOUR) }));
    assert.deepEqual((await a.client.get('/events?category=talk')).body.events.map((e: any) => e.title), ['Charla']);
    assert.equal((await a.client.get('/events')).body.events.length, 2);
    assert.deepEqual((await a.client.get('/events?scope=past')).body.events.map((e: any) => e.title), ['Pasada']);
  });
});

describe('Biblioteca', () => {
  test('la ve cualquiera; solo documents.manage la gestiona', async () => {
    const user = await userWithRoles(['registered']);
    const doc = { title: 'Manifiesto', category: 'publications', url: 'https://example.org/manifiesto' };
    assert.equal((await user.client.post('/documents', doc)).status, 403);
    const a = await admin();
    const created = await a.client.post('/documents', doc);
    assert.equal(created.status, 201);
    assert.equal((await user.client.get('/documents')).body.documents.length, 1);
    assert.equal((await a.client.post('/documents', { ...doc, url: 'javascript:alert(1)' })).status, 400);
    assert.equal((await a.client.del(`/documents/${created.body.document.id}`)).status, 200);
  });

  test('fichero: solo PDF o imágenes reales', async () => {
    const a = await admin();
    const id = (await a.client.post('/documents', { title: 'Cartel', category: 'posters' })).body.document.id;
    const put = (body: Buffer, type: string) =>
      fetch(`${baseUrl}/api/documents/${id}/file?name=cartel.pdf`, {
        method: 'PUT',
        headers: { 'content-type': type, 'x-requested-with': 'uce-app', cookie: a.client.cookie },
        body: new Uint8Array(body),
      });
    assert.equal((await put(Buffer.from('<html>no</html>'), 'application/pdf')).status, 400);
    const ok = await put(Buffer.from('%PDF-1.4\n%fake\n'), 'application/pdf');
    assert.equal(ok.status, 200);
    const file = await fetch(baseUrl + (await ok.json()).document.file.url, { headers: { cookie: a.client.cookie } });
    assert.equal(file.headers.get('content-type'), 'application/pdf');
    assert.match(file.headers.get('content-disposition') ?? '', /^attachment/);
  });
});

describe('Panel de datos', () => {
  test('solo con data.explore; contactos exige además people.view y queda registrado', async () => {
    const creator = await userWithRoles(['registered', 'table_creator'], 'Creadora');
    assert.equal((await creator.client.get('/explore/tables')).status, 403);

    const table = (await creator.client.post('/tables', tableInput({ name: 'Mesa Centro' }))).body.table;
    const m = await militant('Pablo');
    await m.client.post(`/tables/${table.id}/attend`);
    await m.client.post(`/tables/${table.id}/people`, { name: 'Ana López', email: 'ana@example.org', consent: true });

    const a = await admin();
    const res = await a.client.get(`/explore/contacts?q=otra&tableId=${table.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 0);
    const hit = await a.client.get(`/explore/contacts?q=López&userId=${m.id}`);
    assert.equal(hit.body.total, 1);
    assert.equal(hit.body.rows[0].user, 'Pablo');
    assert.equal(hit.body.rows[0].table, 'Mesa Centro');
    const log = await pool.query(`SELECT 1 FROM sensitive_access_log WHERE resource = 'people_list'`);
    assert.ok(log.rowCount! >= 2);
  });

  test('pagina, filtra por fechas y el texto no se inyecta en el SQL', async () => {
    const a = await admin();
    for (let i = 0; i < 30; i++) {
      await a.client.post('/events', { title: `Evento ${i}`, category: 'talk', startsAt: iso((i + 1) * 24 * HOUR) });
    }
    const p1 = await a.client.get('/explore/events');
    assert.equal(p1.body.total, 30);
    assert.equal(p1.body.rows.length, 25);
    const p2 = await a.client.get('/explore/events?page=2');
    assert.equal(p2.body.rows.length, 5);
    const day = iso(3 * 24 * HOUR).slice(0, 10);
    const ranged = await a.client.get(`/explore/events?from=${day}&to=${day}`);
    assert.ok(ranged.body.total >= 1 && ranged.body.total <= 2);
    const injected = await a.client.get(`/explore/events?q=${encodeURIComponent("'; DROP TABLE events; --")}`);
    assert.equal(injected.status, 200);
    assert.equal(injected.body.total, 0);
    const all = await a.client.get('/explore/events?export=1');
    assert.equal(all.body.rows.length, 30);
    const exported = await pool.query(`SELECT 1 FROM security_log WHERE event_type = 'data_exported'`);
    assert.equal(exported.rowCount, 1);
  });

  test('las mesas muestran sus funciones; los filtros de campaña funcionan', async () => {
    const c = await campaign('Vivienda');
    const creator = await userWithRoles(['registered', 'table_creator']);
    await creator.client.post('/tables', tableInput({ name: 'Con firmas', functions: withSignatures(c.id) }));
    await creator.client.post('/tables', tableInput({ name: 'Sin firmas', functions: BASIC_FUNCTIONS }));
    const a = await admin();
    const res = await a.client.get(`/explore/tables?campaignId=${c.id}`);
    assert.deepEqual(res.body.rows.map((r: any) => r.name), ['Con firmas']);
    assert.match(res.body.rows[0].functions, /Recoger firmas \(Vivienda\)/);
  });
});
