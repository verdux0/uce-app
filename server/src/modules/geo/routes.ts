import { Router, type Request } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../http/auth.ts';
import { badRequest, HttpError } from '../../http/errors.ts';
import { getTile, resolveShortLink, searchPlaces } from './external.ts';
import { parseMapsLink } from './parse.ts';

export const geoRouter = Router();

/** Límite por usuario para no abusar de los servicios gratuitos de OpenStreetMap. */
const hits = new Map<string, number[]>();
function perUserLimit(req: Request, max = 30) {
  const now = Date.now();
  const recent = (hits.get(req.user!.id) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= max) throw new HttpError(429, 'rate_limited', 'Demasiadas búsquedas seguidas. Espera un minuto.');
  recent.push(now);
  hits.set(req.user!.id, recent);
}

const unavailable = () =>
  new HttpError(502, 'geo_unavailable', 'El buscador de lugares no responde ahora. Prueba en un momento o pega un enlace de Google Maps.');

const canPlaceTables = requirePermission('tables.create', 'tables.edit', 'tables.manage');

geoRouter.get('/search', canPlaceTables, async (req, res) => {
  const q = z.string().trim().min(3, 'Escribe al menos 3 letras.').max(150).parse(req.query.q);
  perUserLimit(req);
  try {
    res.json({ places: await searchPlaces(q) });
  } catch {
    throw unavailable();
  }
});

/** Lee un enlace de Google Maps (también los cortos de «Compartir»). */
geoRouter.get('/resolve', canPlaceTables, async (req, res) => {
  const url = z.string().trim().min(1).max(2000).parse(req.query.url);
  let parsed = parseMapsLink(url);
  if (parsed.kind === 'short') {
    perUserLimit(req);
    try {
      parsed = parseMapsLink(await resolveShortLink(parsed.url));
    } catch {
      throw badRequest('No hemos podido abrir ese enlace corto. Ábrelo en el navegador y copia la dirección completa.');
    }
  }
  if (parsed.kind === 'invalid') throw badRequest(parsed.reason, { mapsUrl: parsed.reason });
  if (parsed.kind === 'short') throw badRequest('No hemos podido abrir ese enlace corto.');
  res.json(parsed);
});

/** Teselas de OpenStreetMap a través del servidor (caché + sin IP del usuario a terceros). */
geoRouter.get('/tile/:z/:x/:y', async (req, res) => {
  const { z: zoom, x, y } = z
    .object({ z: z.coerce.number().int().min(12).max(18), x: z.coerce.number().int().min(0), y: z.coerce.number().int().min(0) })
    .parse(req.params);
  if (x >= 2 ** zoom || y >= 2 ** zoom) throw badRequest('Tesela fuera de rango.');
  try {
    const png = await getTile(zoom, x, y);
    res.set('Cache-Control', 'private, max-age=604800').type('image/png').send(png);
  } catch {
    throw unavailable();
  }
});
