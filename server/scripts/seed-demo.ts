// Datos de DEMOSTRACIÓN (ficticios) para desarrollo local. Se niega a ejecutarse en producción.
// Uso: npm run seed:demo
import { config } from '../src/config.ts';
import { pool } from '../src/db.ts';
import { migrate } from '../src/migrate.ts';
import { hashPassword } from '../src/modules/auth/passwords.ts';

if (config.isProduction) {
  console.error('seed:demo no se puede ejecutar en producción.');
  process.exit(1);
}

const PASSWORD = 'demo-uce-2026';
const users = [
  { email: 'admin@demo.local', name: 'Admin Demo', roles: ['registered', 'admin', 'security_admin'] },
  { email: 'creador@demo.local', name: 'Creadora Demo', roles: ['registered', 'table_creator'] },
  { email: 'usuario@demo.local', name: 'Usuario Demo', roles: ['registered'] },
];

await migrate(pool);
const hash = await hashPassword(PASSWORD);
const ids: Record<string, string> = {};
for (const u of users) {
  const { rows } = await pool.query(
    `INSERT INTO users (email, password_hash, display_name, account_status, email_verified_at)
     VALUES ($1, $2, $3, 'active', now())
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash RETURNING id`,
    [u.email, hash, u.name],
  );
  ids[u.email] = rows[0].id;
  await pool.query(
    `INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE key = ANY($2) ON CONFLICT DO NOTHING`,
    [rows[0].id, u.roles],
  );
}

const organizer = ids['creador@demo.local'];
const existing = await pool.query('SELECT count(*)::int AS n FROM activity_tables WHERE organizer_id = $1', [organizer]);
if (existing.rows[0].n === 0) {
  const tables = [
    ['Mesa informativa Plaza Mayor', 'Centro', 'Plaza Mayor, junto a la fuente', '-1 hour', '+2 hours', 10],
    ['Mesa en la facultad', 'Universidad', 'Entrada principal del campus', '+1 day', '+1 day 3 hours', 6],
    ['Mesa del mercado', 'Barrio Norte', 'Puerta del mercado municipal', '-7 days', '-7 days +3 hours', 8],
  ] as const;
  for (const [name, zone, address, start, end, max] of tables) {
    await pool.query(
      `INSERT INTO activity_tables (name, organizer_id, zone, address, starts_at, ends_at, max_attendees, description)
       VALUES ($1, $2, $3, $4, now() + $5::interval, now() + $6::interval, $7, 'Mesa de demostración con datos ficticios.')`,
      [name, organizer, zone, address, start, end, max],
    );
  }
}

// Catálogo y campaña de ejemplo (fase 3). Las firmas se activan solo en local para poder probarlas.
const hasProducts = await pool.query('SELECT count(*)::int AS n FROM products');
if (hasProducts.rows[0].n === 0) {
  const products = [
    ['Periódico De Verdad', 'publications', 'Periódicos', 150],
    ['Revista mensual', 'publications', 'Revistas', 300],
    ['Pegatina', 'souvenirs', 'Pegatinas', 50],
    ['Chapa', 'souvenirs', 'Chapas', 100],
    ['Pack electoral', 'electoral_packs', '', 500],
  ] as const;
  for (const [name, category, sub, price] of products) {
    await pool.query('INSERT INTO products (name, category, subcategory, price_cents) VALUES ($1, $2, $3, $4)', [
      name,
      category,
      sub,
      price,
    ]);
  }
  await pool.query(`INSERT INTO signature_campaigns (name, description, form_schema) VALUES ($1, $2, $3)`, [
    'Campaña de ejemplo',
    'Campaña ficticia para probar la herramienta de firmas.',
    JSON.stringify([
      { key: 'nombre', label: 'Nombre y apellidos', type: 'text', required: true },
      { key: 'municipio', label: 'Municipio', type: 'text', required: false },
      { key: 'acepta', label: 'Apoya la iniciativa', type: 'checkbox', required: true },
    ]),
  ]);
}
await pool.query(`UPDATE feature_flags SET enabled = true WHERE key = 'signatures_enabled'`);
// Fase 3+: ubicación de ejemplo y fechas de campaña (no pisa lo que ya se haya editado).
await pool.query(
  `UPDATE activity_tables SET lat = 40.4155, lng = -3.7074 WHERE name = 'Mesa informativa Plaza Mayor' AND lat IS NULL`,
);
await pool.query(
  `UPDATE signature_campaigns SET starts_on = current_date - 3, ends_on = current_date + 14
    WHERE name = 'Campaña de ejemplo' AND starts_on IS NULL`,
);

console.log(`\nDatos de demostración listos. Contraseña de todas las cuentas: ${PASSWORD}`);
for (const u of users) console.log(`  ${u.email.padEnd(22)} ${u.roles.join(', ')}`);
await pool.end();
