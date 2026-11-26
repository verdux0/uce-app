// Uso: npm run grant-role -w server -- correo@ejemplo.org admin
// Sirve para crear el primer administrador (después se hace desde el panel). Queda en el registro de seguridad.
import { pool } from '../src/db.ts';

const ROLES = 'registered, affiliate, table_creator, admin, security_admin';
const [email, roleKey] = process.argv.slice(2);
if (!email || !roleKey) {
  console.error(`Uso: npm run grant-role -w server -- <correo> <rol>   (roles: ${ROLES})`);
  process.exit(1);
}

const user = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
const role = await pool.query('SELECT id FROM roles WHERE key = $1', [roleKey]);
if (!user.rows[0]) {
  console.error('No existe ningún usuario con ese correo. Regístrate primero en la app.');
} else if (!role.rows[0]) {
  console.error(`No existe el rol "${roleKey}". Roles: ${ROLES}`);
} else {
  await pool.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
    user.rows[0].id,
    role.rows[0].id,
  ]);
  await pool.query(
    `INSERT INTO security_log (event_type, severity, target_id, description, metadata)
     VALUES ('role_granted_cli', 'critical', $1, 'Rol asignado desde la línea de comandos', $2)`,
    [user.rows[0].id, { role: roleKey }],
  );
  console.log(`Rol ${roleKey} asignado a ${email}.`);
}
await pool.end();
