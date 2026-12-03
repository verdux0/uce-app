import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { pool } from '../src/db.ts';
import { HOUR, iso, tableInput, userWithRoles, useTestApp } from './helpers.ts';

useTestApp();

async function createTable(over: Record<string, unknown> = {}) {
  const creator = await userWithRoles(['registered', 'table_creator'], 'Creadora');
  const res = await creator.client.post('/tables', tableInput(over));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { creator, table: res.body.table };
}

describe('Mesas: estados', () => {
  test('el estado se calcula a partir de las fechas', async () => {
    const { creator } = await createTable();
    const upcoming = await creator.client.post('/tables', tableInput({ startsAt: iso(HOUR), endsAt: iso(2 * HOUR) }));
    assert.equal(upcoming.body.table.status, 'upcoming');
    const finished = await creator.client.post('/tables', tableInput({ startsAt: iso(-3 * HOUR), endsAt: iso(-HOUR) }));
    assert.equal(finished.body.table.status, 'finished');

    const current = await creator.client.get('/tables?scope=current');
    assert.deepEqual(current.body.tables.map((t: any) => t.status).sort(), ['active', 'upcoming']);
    const past = await creator.client.get('/tables?scope=finished');
    assert.equal(past.body.tables.length, 1);
  });

  test('el fin debe ser posterior al inicio', async () => {
    const creator = await userWithRoles(['registered', 'table_creator']);
    const res = await creator.client.post('/tables', tableInput({ startsAt: iso(HOUR), endsAt: iso(0) }));
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.endsAt);
  });

  test('solo tables.manage puede forzar el estado, y queda registrado', async () => {
    const { creator, table } = await createTable();
    const denied = await creator.client.put(`/tables/${table.id}/status`, { status: 'finished' });
    assert.equal(denied.status, 403);

    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const forced = await admin.client.put(`/tables/${table.id}/status`, { status: 'finished' });
    assert.equal(forced.body.table.status, 'finished');
    assert.equal(forced.body.table.statusForced, true);
    const log = await pool.query(`SELECT 1 FROM security_log WHERE event_type = 'table_status_forced'`);
    assert.equal(log.rowCount, 1);
  });

  test('finalizar una mesa activa adelanta su fin', async () => {
    const { creator, table } = await createTable();
    const res = await creator.client.post(`/tables/${table.id}/finish`);
    assert.equal(res.body.table.status, 'finished');
    assert.equal(res.body.table.statusForced, false);
  });

  test('una mesa finalizada solo la corrige un administrador', async () => {
    const { creator, table } = await createTable();
    await creator.client.post(`/tables/${table.id}/finish`);
    const edit = await creator.client.put(`/tables/${table.id}`, tableInput({ startsAt: iso(-3 * HOUR), endsAt: iso(-HOUR), name: 'Otro' }));
    assert.equal(edit.status, 403);

    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const fix = await admin.client.put(`/tables/${table.id}`, tableInput({ startsAt: iso(-3 * HOUR), endsAt: iso(-HOUR), name: 'Corregida' }));
    assert.equal(fix.status, 200);
    assert.equal(fix.body.table.name, 'Corregida');
  });
});

describe('Mesas: permisos', () => {
  test('un usuario registrado no puede crear mesas', async () => {
    const user = await userWithRoles(['registered']);
    const res = await user.client.post('/tables', tableInput());
    assert.equal(res.status, 403);
    const log = await pool.query(`SELECT 1 FROM security_log WHERE event_type = 'access_denied'`);
    assert.equal(log.rowCount, 1);
  });

  test('un creador no puede editar ni borrar mesas de otro', async () => {
    const { table } = await createTable();
    const other = await userWithRoles(['registered', 'table_creator'], 'Otra');
    assert.equal((await other.client.put(`/tables/${table.id}`, tableInput({ name: 'X' }))).status, 403);
    assert.equal((await other.client.del(`/tables/${table.id}`)).status, 403);
  });

  test('la lista de asistentes exige tables.attendees.view', async () => {
    const { table } = await createTable();
    const user = await userWithRoles(['registered', 'affiliate']);
    await user.client.post(`/tables/${table.id}/attend`);
    assert.equal((await user.client.get(`/tables/${table.id}/attendees`)).status, 403);

    const creator = await userWithRoles(['registered', 'table_creator']);
    const list = await creator.client.get(`/tables/${table.id}/attendees`);
    assert.equal(list.status, 200);
    assert.equal(list.body.attendees.length, 1);
  });

  test('sin sesión no se ve nada', async () => {
    const { Client } = await import('./helpers.ts');
    assert.equal((await new Client().get('/tables')).status, 401);
  });
});

describe('Mesas: asistencia y capacidad', () => {
  test('asistir sube el contador; repetir no duplica; cancelar libera la plaza', async () => {
    const { table } = await createTable({ maxAttendees: 2 });
    const user = await userWithRoles(['registered', 'affiliate']);

    const a = await user.client.post(`/tables/${table.id}/attend`);
    assert.equal(a.status, 200);
    assert.equal(a.body.table.attendeeCount, 1);
    assert.equal(a.body.table.attending, true);

    const again = await user.client.post(`/tables/${table.id}/attend`);
    assert.equal(again.body.table.attendeeCount, 1);

    const cancel = await user.client.del(`/tables/${table.id}/attend`);
    assert.equal(cancel.body.table.attendeeCount, 0);
    assert.equal(cancel.body.table.attending, false);

    const back = await user.client.post(`/tables/${table.id}/attend`);
    assert.equal(back.body.table.attendeeCount, 1);
    const rows = await pool.query('SELECT count(*)::int AS n FROM table_attendance WHERE table_id = $1', [table.id]);
    assert.equal(rows.rows[0].n, 1, 'una sola fila por (mesa, usuario)');
  });

  test('con la mesa llena se rechaza con «No quedan plazas»', async () => {
    const { table } = await createTable({ maxAttendees: 1 });
    const u1 = await userWithRoles(['registered', 'affiliate'], 'Uno');
    const u2 = await userWithRoles(['registered', 'affiliate'], 'Dos');
    assert.equal((await u1.client.post(`/tables/${table.id}/attend`)).status, 200);
    const full = await u2.client.post(`/tables/${table.id}/attend`);
    assert.equal(full.status, 409);
    assert.equal(full.body.error.code, 'table_full');
  });

  test('CONCURRENCIA: 20 personas a la vez por 5 plazas → exactamente 5 dentro', async () => {
    const { table } = await createTable({ maxAttendees: 5 });
    const users = await Promise.all(Array.from({ length: 20 }, (_, i) => userWithRoles(['registered', 'affiliate'], `U${i}`)));
    const results = await Promise.all(users.map((u) => u.client.post(`/tables/${table.id}/attend`)));

    assert.equal(results.filter((r) => r.status === 200).length, 5);
    assert.equal(results.filter((r) => r.status === 409).length, 15);
    const { rows } = await pool.query(
      'SELECT count(*)::int AS n FROM table_attendance WHERE table_id = $1 AND cancelled_at IS NULL',
      [table.id],
    );
    assert.equal(rows[0].n, 5);
  });

  test('CONCURRENCIA: el mismo usuario pulsando 10 veces a la vez ocupa una sola plaza', async () => {
    const { table } = await createTable({ maxAttendees: 5 });
    const user = await userWithRoles(['registered', 'affiliate']);
    const results = await Promise.all(Array.from({ length: 10 }, () => user.client.post(`/tables/${table.id}/attend`)));
    assert.ok(results.every((r) => r.status === 200));
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM table_attendance WHERE table_id = $1', [table.id]);
    assert.equal(rows[0].n, 1);
  });

  test('no se puede asistir ni cancelar en una mesa finalizada', async () => {
    const { creator, table } = await createTable();
    const user = await userWithRoles(['registered', 'affiliate']);
    await user.client.post(`/tables/${table.id}/attend`);
    await creator.client.post(`/tables/${table.id}/finish`);

    assert.equal((await user.client.del(`/tables/${table.id}/attend`)).body.error.code, 'table_finished');
    const other = await userWithRoles(['registered', 'affiliate'], 'Tarde');
    assert.equal((await other.client.post(`/tables/${table.id}/attend`)).body.error.code, 'table_finished');
  });

  test('se puede apuntar a una mesa próxima', async () => {
    const { table } = await createTable({ startsAt: iso(HOUR), endsAt: iso(2 * HOUR) });
    const user = await userWithRoles(['registered', 'affiliate']);
    const res = await user.client.post(`/tables/${table.id}/attend`);
    assert.equal(res.status, 200);
    assert.equal(res.body.table.status, 'upcoming');
  });

  test('no se pueden poner menos plazas que asistentes', async () => {
    const { creator, table } = await createTable({ maxAttendees: 3 });
    for (const n of ['A', 'B']) await (await userWithRoles(['registered', 'affiliate'], n)).client.post(`/tables/${table.id}/attend`);
    const res = await creator.client.put(`/tables/${table.id}`, tableInput({ maxAttendees: 1 }));
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.maxAttendees);
  });
});
