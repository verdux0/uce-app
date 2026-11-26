// Compartido por servidor y cliente: sin dependencias de Node ni del navegador.
/**
 * Lee coordenadas de un enlace de Google Maps (o de coordenadas escritas a mano).
 * Formatos admitidos:
 *   https://www.google.com/maps/place/Plaza/@40.41,-3.70,17z/data=…!3d40.4153!4d-3.7071   (preferimos !3d/!4d: es el lugar exacto)
 *   https://www.google.com/maps/@40.41,-3.70,15z
 *   https://www.google.com/maps?q=40.41,-3.70  ·  ?q=loc:40.41,-3.70  ·  ?ll=40.41,-3.70
 *   https://www.google.com/maps/search/?api=1&query=40.41,-3.70
 *   https://consent.google.com/…?continue=<enlace de maps>   (pantalla de cookies de la UE)
 *   40.4168, -3.7038
 * Enlaces cortos (maps.app.goo.gl, goo.gl/maps): hay que seguir la redirección (lo hace el servidor).
 * Si el enlace solo trae un texto (?q=Plaza Mayor Madrid) se devuelve como búsqueda.
 */
export type ParsedLink =
  | { kind: 'coords'; lat: number; lng: number }
  | { kind: 'query'; query: string }
  | { kind: 'short'; url: string }
  | { kind: 'invalid'; reason: string };

const NUM = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
const PAIR = new RegExp(String.raw`^\s*${NUM}\s*,\s*${NUM}\s*$`);

export const SHORT_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl']);

export function isGoogleMapsHost(host: string) {
  return (
    host === 'maps.google.com' ||
    /^(www\.)?google\.[a-z.]{2,6}$/.test(host) ||
    /^maps\.google\.[a-z.]{2,6}$/.test(host) ||
    host === 'consent.google.com'
  );
}

function valid(lat: number, lng: number): ParsedLink {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return { kind: 'invalid', reason: 'Las coordenadas del enlace no son válidas.' };
  }
  return { kind: 'coords', lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

function pair(text: string | null): ParsedLink | null {
  if (!text) return null;
  const m = PAIR.exec(text.replace(/^loc:/, ''));
  return m ? valid(Number(m[1]), Number(m[2])) : null;
}

export function parseMapsLink(input: string): ParsedLink {
  const text = input.trim();
  if (!text) return { kind: 'invalid', reason: 'Pega un enlace de Google Maps.' };

  const plain = pair(text);
  if (plain) return plain;

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { kind: 'invalid', reason: 'No parece un enlace. Cópialo desde Google Maps → Compartir.' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { kind: 'invalid', reason: 'Enlace no válido.' };
  const host = url.hostname.toLowerCase();

  if (SHORT_HOSTS.has(host)) {
    if (host === 'goo.gl' && !url.pathname.startsWith('/maps')) return { kind: 'invalid', reason: 'No es un enlace de Google Maps.' };
    return { kind: 'short', url: url.toString() };
  }
  if (!isGoogleMapsHost(host)) return { kind: 'invalid', reason: 'No es un enlace de Google Maps.' };

  if (host === 'consent.google.com') {
    const cont = url.searchParams.get('continue');
    return cont ? parseMapsLink(cont) : { kind: 'invalid', reason: 'No es un enlace de Google Maps.' };
  }

  const full = decodeURIComponent(url.pathname + url.search + url.hash);

  // 1) Lugar exacto: !3d<lat>!4d<lng>
  const exact = new RegExp(String.raw`!3d${NUM}!4d${NUM}`).exec(full);
  if (exact) return valid(Number(exact[1]), Number(exact[2]));

  // 2) Parámetros con coordenadas
  for (const key of ['q', 'query', 'll', 'center', 'destination', 'daddr']) {
    const parsed = pair(url.searchParams.get(key));
    if (parsed) return parsed;
  }

  // 3) Centro del mapa: /@<lat>,<lng>,<zoom>z
  const at = new RegExp(String.raw`/@${NUM},${NUM}`).exec(full);
  if (at) return valid(Number(at[1]), Number(at[2]));

  // 4) Solo texto: se usa como búsqueda
  const q = url.searchParams.get('q') ?? url.searchParams.get('query');
  if (q?.trim()) return { kind: 'query', query: q.trim().slice(0, 200) };
  const place = /\/maps\/(?:place|search)\/([^/@]+)/.exec(url.pathname);
  if (place) return { kind: 'query', query: decodeURIComponent(place[1]).replace(/\+/g, ' ').slice(0, 200) };

  return { kind: 'invalid', reason: 'Este enlace no trae la ubicación. Abre el lugar en Google Maps y usa «Compartir».' };
}

/** Enlace para abrir unas coordenadas en Google Maps (cuando no se guardó el enlace original). */
export const googleMapsUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
