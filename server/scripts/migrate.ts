// Uso: npm run migrate
import { pool } from '../src/db.ts';
import { migrate } from '../src/migrate.ts';

await migrate(pool);
await pool.end();
console.log('Base de datos al día.');
