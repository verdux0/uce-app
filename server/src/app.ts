import express from 'express';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.ts';
import { csrfProtection, loadSession, requireAuth } from './http/auth.ts';
import { errorHandler, notFound } from './http/errors.ts';
import { accountRouter } from './modules/auth/account-routes.ts';
import { authRouter } from './modules/auth/routes.ts';
import { rolesRouter } from './modules/roles/routes.ts';
import { securityRouter } from './modules/security/routes.ts';
import { tablesRouter } from './modules/tables/routes.ts';
import { usersRouter } from './modules/users/routes.ts';
import { peopleRouter } from './modules/people/routes.ts';
import { salesRouter } from './modules/sales/routes.ts';
import { settingsRouter } from './modules/settings/routes.ts';
import { geoRouter } from './modules/geo/routes.ts';
import { signaturesRouter } from './modules/signatures/routes.ts';
import { eventsRouter } from './modules/events/routes.ts';
import { documentsRouter } from './modules/documents/routes.ts';
import { exploreRouter } from './modules/explore/routes.ts';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Detrás de un proxy inverso (nginx, Caddy…) para leer bien la IP del cliente.
  app.set('trust proxy', config.isProduction ? 1 : false);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // blob: para la vista previa de la portada antes de subirla.
          imgSrc: ["'self'", 'data:', 'blob:'],
          styleSrc: ["'self'"],
          scriptSrc: ["'self'"],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      referrerPolicy: { policy: 'same-origin' },
    }),
  );

  const api = express.Router();
  api.use(express.json({ limit: '100kb' }));
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(csrfProtection);
  api.use(loadSession);

  api.use('/auth', authRouter);
  api.use('/account', requireAuth, accountRouter);
  api.use('/users', requireAuth, usersRouter);
  api.use('/roles', requireAuth, rolesRouter);
  api.use('/tables', requireAuth, tablesRouter);
  api.use('/security', requireAuth, securityRouter);
  api.use('/settings', requireAuth, settingsRouter);
  api.use('/geo', requireAuth, geoRouter);
  api.use('/explore', requireAuth, exploreRouter);
  // Herramientas de mesa (fase 3): sus rutas incluyen /tables/:id/... y sus propios recursos.
  api.use(requireAuth, peopleRouter, signaturesRouter, salesRouter);
  // Fase 4: eventos y biblioteca.
  api.use(requireAuth, eventsRouter, documentsRouter);
  api.use((_req, _res, next) => next(notFound()));
  api.use(errorHandler);

  app.use('/api', api);

  // En producción, Express sirve también la app web compilada (un solo dominio, sin CORS).
  const clientDist = fileURLToPath(new URL('../../client/dist', import.meta.url));
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile('index.html', { root: clientDist }));
  }

  return app;
}
