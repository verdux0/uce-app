import pg from 'pg';
import { config } from './config.ts';

// Las columnas `date` (sin hora) se devuelven como texto «2026-11-26», no como Date:
// así no cambian de día por la zona horaria del servidor.
pg.types.setTypeParser(1082, (v: string) => v);

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

export type Db = pg.Pool | pg.PoolClient;

/** Ejecuta fn dentro de una transacción; hace ROLLBACK si lanza un error. */
export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
