import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { pool } from '../src/db.ts';
import { devOutbox } from '../src/modules/auth/mailer.ts';
import { Client, PASSWORD, userWithRoles, useTestApp, baseUrl } from './helpers.ts';

useTestApp();

const lastLink = (path: string) => {
  const mail = devOutbox.at(-1)!;
  const m = mail.text.match(new RegExp(`/${path}\\?token=([\\w-]+)`));
  assert.ok(m, `no hay enlace /${path} en el correo`);
  return m[1];
};

describe('Autenticación', () => {
  test('registro → verificación → inicio de sesión → cierre', async () => {
    const c = new Client();
    const reg = await c.post('/auth/register', { email: 'Ana@Test.local', password: PASSWORD, displayName: 'Ana', acceptPrivacy: true });
    assert.equal(reg.status, 201);

    const before = await c.post('/auth/login', { email: 'ana@test.local', password: PASSWORD });
    assert.equal(before.body.error.code, 'email_not_verified');

    assert.equal((await c.post('/auth/verify-email', { token: lastLink('verificar') })).status, 200);
    assert.equal((await c.post('/auth/login', { email: 'ana@test.local', password: PASSWORD })).status, 200);

    const me = await c.get('/auth/me');
    assert.equal(me.body.user.displayName, 'Ana');
    const roles = await pool.query(
      `SELECT r.key FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE u.email = 'ana@test.local'`,
    );
    assert.deepEqual(roles.rows.map((r) => r.key), ['registered'], 'rol por defecto asignado');
    assert.ok(!me.body.user.permissions.includes('tables.view'), 'registrarse no da acceso a Mesas (solo militantes)');

    await c.post('/auth/logout');
    assert.equal((await c.get('/auth/me')).body.user, null);
  });

  test('registrar un correo existente no lo revela', async () => {
    const c = new Client();
    await c.post('/auth/register', { email: 'b@test.local', password: PASSWORD, displayName: 'B', acceptPrivacy: true });
    const again = await c.post('/auth/register', { email: 'b@test.local', password: PASSWORD, displayName: 'B', acceptPrivacy: true });
    assert.equal(again.status, 201);
    assert.match(devOutbox.at(-1)!.subject, /Ya tienes cuenta/);
  });

  test('la contraseña se guarda con hash, nunca en claro', async () => {
    const { id } = await userWithRoles(['registered']);
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [id]);
    assert.match(rows[0].password_hash, /^scrypt\$/);
    assert.ok(!rows[0].password_hash.includes(PASSWORD));
  });

  test('límite de intentos: tras 5 fallos se bloquea aunque la contraseña sea buena', async () => {
    const { email } = await userWithRoles(['registered']);
    const c = new Client();
    for (let i = 0; i < 5; i++) {
      assert.equal((await c.post('/auth/login', { email, password: 'mala-contraseña' })).status, 401);
    }
    const blocked = await c.post('/auth/login', { email, password: PASSWORD });
    assert.equal(blocked.status, 429);
    const critical = await pool.query(`SELECT 1 FROM security_log WHERE event_type = 'login_failed' AND severity = 'critical'`);
    assert.ok(critical.rowCount! >= 1);
  });

  test('el registro de seguridad no guarda el correo de los intentos fallidos', async () => {
    const c = new Client();
    await c.post('/auth/login', { email: 'nadie@test.local', password: 'x' });
    const { rows } = await pool.query(`SELECT metadata::text AS m FROM security_log WHERE event_type = 'login_failed'`);
    assert.ok(!rows[0].m.includes('nadie@test.local'));
  });

  test('recuperar contraseña: el enlace es de un solo uso y cierra todas las sesiones', async () => {
    const { email, client } = await userWithRoles(['registered']);
    await new Client().post('/auth/forgot-password', { email });
    const token = lastLink('restablecer');
    const c = new Client();
    assert.equal((await c.post('/auth/reset-password', { token, password: 'otra-contraseña-larga' })).status, 200);
    assert.equal((await c.post('/auth/reset-password', { token, password: 'otra-contraseña-larga' })).status, 400);
    assert.equal((await client.get('/auth/me')).body.user, null, 'la sesión antigua queda revocada');
    assert.equal((await c.post('/auth/login', { email, password: 'otra-contraseña-larga' })).status, 200);
  });

  test('cambiar la contraseña exige la actual y cierra las demás sesiones', async () => {
    const { email, client } = await userWithRoles(['registered']);
    const other = new Client();
    await other.post('/auth/login', { email, password: PASSWORD });

    const bad = await client.post('/account/password', { currentPassword: 'mala', newPassword: 'nueva-contraseña-1' });
    assert.equal(bad.status, 400);
    const ok = await client.post('/account/password', { currentPassword: PASSWORD, newPassword: 'nueva-contraseña-1' });
    assert.equal(ok.status, 200);
    assert.notEqual((await client.get('/auth/me')).body.user, null, 'la sesión actual sigue');
    assert.equal((await other.get('/auth/me')).body.user, null, 'la otra sesión se cierra');
  });

  test('una cuenta desactivada pierde sus sesiones y no puede entrar', async () => {
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const user = await userWithRoles(['registered']);
    assert.equal((await admin.client.patch(`/users/${user.id}/status`, { status: 'disabled' })).status, 200);
    assert.equal((await user.client.get('/auth/me')).body.user, null);
    const login = await new Client().post('/auth/login', { email: user.email, password: PASSWORD });
    assert.equal(login.body.error.code, 'account_disabled');
  });
});

describe('Protección CSRF', () => {
  test('rechaza peticiones sin la cabecera de la app', async () => {
    const res = await fetch(baseUrl + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.c', password: 'x' }),
    });
    assert.equal(res.status, 403);
  });

  test('rechaza peticiones desde otro origen', async () => {
    const res = await fetch(baseUrl + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'uce-app', origin: 'https://malicioso.example' },
      body: JSON.stringify({ email: 'a@b.c', password: 'x' }),
    });
    assert.equal(res.status, 403);
  });
});

describe('Roles y permisos', () => {
  test('un admin asigna roles; queda registrado', async () => {
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const user = await userWithRoles(['registered']);
    const roles = (await admin.client.get('/roles')).body.roles;
    const creator = roles.find((r: any) => r.key === 'table_creator');
    const registered = roles.find((r: any) => r.key === 'registered');
    const res = await admin.client.put(`/users/${user.id}/roles`, { roleIds: [registered.id, creator.id] });
    assert.equal(res.status, 200);
    assert.ok((await user.client.get('/auth/me')).body.user.permissions.includes('tables.create'));
    const log = await pool.query(`SELECT 1 FROM security_log WHERE event_type = 'user_roles_changed'`);
    assert.equal(log.rowCount, 1);
  });

  test('permiso suelto asignado a un usuario', async () => {
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const user = await userWithRoles(['registered']);
    await admin.client.put(`/users/${user.id}/permissions`, { permissionKeys: ['tables.attendees.view'] });
    assert.ok((await user.client.get('/auth/me')).body.user.permissions.includes('tables.attendees.view'));
  });

  test('un admin sin security.manage no puede repartir permisos de seguridad', async () => {
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const user = await userWithRoles(['registered']);
    const res = await admin.client.put(`/users/${user.id}/permissions`, { permissionKeys: ['security.view'] });
    assert.equal(res.status, 403);
    const secRole = (await admin.client.get('/roles')).body.roles.find((r: any) => r.key === 'security_admin');
    assert.equal((await admin.client.put(`/users/${user.id}/roles`, { roleIds: [secRole.id] })).status, 403);
  });

  test('nadie cambia sus propios roles', async () => {
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    assert.equal((await admin.client.put(`/users/${admin.id}/roles`, { roleIds: [] })).status, 403);
  });

  test('roles editables: crear un rol con permisos', async () => {
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const res = await admin.client.post('/roles', { name: 'Coordinación de zona', permissionKeys: ['tables.view', 'tables.create'] });
    assert.equal(res.status, 201);
    const role = (await admin.client.get('/roles')).body.roles.find((r: any) => r.id === res.body.id);
    assert.deepEqual(role.permissionKeys, ['tables.create', 'tables.view']);
  });

  test('un usuario normal no ve el registro de seguridad', async () => {
    const user = await userWithRoles(['registered']);
    assert.equal((await user.client.get('/security/log')).status, 403);
    const sec = await userWithRoles(['registered', 'security_admin'], 'Seg');
    assert.equal((await sec.client.get('/security/log')).status, 200);
  });
});
