import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { after, before, beforeEach } from 'node:test';
import { createApp } from '../src/app.ts';
import { pool } from '../src/db.ts';
import { migrate } from '../src/migrate.ts';
import { hashPassword } from '../src/modules/auth/passwords.ts';

export const PASSWORD = 'contraseña-de-prueba';
let server: Server;
export let baseUrl = '';

/** Registra los hooks comunes: servidor en un puerto libre y base de datos limpia antes de cada prueba. */
export function useTestApp() {
  before(async () => {
    await migrate(pool, { quiet: true });
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(async () => {
    await pool.query(
      `TRUNCATE users, sessions, email_tokens, activity_tables, table_attendance, security_log, user_roles,
                user_permissions, people, table_people, signature_campaigns, signature_records, signature_form_data,
                products, sales, sale_items, propaganda_records, sensitive_access_log, table_images,
                campaign_covers, activity_table_functions, events, documents, document_files CASCADE`,
    );
    // TRUNCATE users CASCADE también vacía feature_flags (updated_by → users): se restauran apagados.
    await pool.query(
      `INSERT INTO feature_flags (key, enabled) VALUES ('signatures_enabled', false), ('affiliation_enabled', false)
       ON CONFLICT (key) DO UPDATE SET enabled = false`,
    );
    // Deshace roles creados en pruebas anteriores.
    await pool.query(
      `DELETE FROM roles WHERE key NOT IN ('registered', 'affiliate', 'table_creator', 'admin', 'security_admin')`,
    );
  });
  after(async () => {
    await new Promise((r) => server.close(r));
    await pool.end();
  });
}

/** Cliente HTTP mínimo que guarda la cookie de sesión y envía la cabecera anti-CSRF. */
export class Client {
  cookie = '';
  async request(method: string, path: string, body?: unknown) {
    const res = await fetch(baseUrl + '/api' + path, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-requested-with': 'uce-app',
        ...(this.cookie ? { cookie: this.cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json as any };
  }
  get = (p: string) => this.request('GET', p);
  post = (p: string, b?: unknown) => this.request('POST', p, b ?? {});
  put = (p: string, b?: unknown) => this.request('PUT', p, b ?? {});
  patch = (p: string, b?: unknown) => this.request('PATCH', p, b ?? {});
  del = (p: string) => this.request('DELETE', p);
}

let hashCache: string | undefined;
/** Crea un usuario activo con los roles indicados y devuelve un cliente con sesión iniciada. */
export async function userWithRoles(roles: string[], name = 'Prueba') {
  hashCache ??= await hashPassword(PASSWORD);
  const email = `${name.toLowerCase().replace(/\W+/g, '')}-${Math.random().toString(36).slice(2, 8)}@test.local`;
  const { rows } = await pool.query(
    `INSERT INTO users (email, password_hash, display_name, account_status, email_verified_at)
     VALUES ($1, $2, $3, 'active', now()) RETURNING id`,
    [email, hashCache, name],
  );
  await pool.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE key = ANY($2)`, [
    rows[0].id,
    roles,
  ]);
  const client = new Client();
  const login = await client.post('/auth/login', { email, password: PASSWORD });
  if (login.status !== 200) throw new Error(`login falló: ${JSON.stringify(login.body)}`);
  return { id: rows[0].id as string, email, client };
}

const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
export const HOUR = 3_600_000;

/** Funciones por defecto de las mesas de prueba (todas menos firmas, que exige campaña). */
export const BASIC_FUNCTIONS = [{ key: 'contacts' }, { key: 'sales' }, { key: 'propaganda' }];
export const withSignatures = (campaignId: string) => [...BASIC_FUNCTIONS, { key: 'signatures', campaignId }];

export function tableInput(over: Record<string, unknown> = {}) {
  return {
    name: 'Mesa de prueba',
    zone: 'Centro',
    address: 'Plaza',
    startsAt: iso(-HOUR),
    endsAt: iso(2 * HOUR),
    maxAttendees: 5,
    functions: BASIC_FUNCTIONS,
    ...over,
  };
}
export { iso };
