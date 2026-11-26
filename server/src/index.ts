import { createApp } from './app.ts';
import { config } from './config.ts';
import { pool } from './db.ts';
import { migrate } from './migrate.ts';

await migrate(pool);
const server = createApp().listen(config.port, () => {
  console.log(`UCE App escuchando en http://localhost:${config.port} (${config.nodeEnv})`);
});

const shutdown = () => server.close(() => pool.end().then(() => process.exit(0)));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
