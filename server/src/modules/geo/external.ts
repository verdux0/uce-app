/**
 * Peticiones a servicios externos (OpenStreetMap, Wikidata/Wikimedia, Google para enlaces cortos).
 * Las hace SIEMPRE el servidor: así el navegador de quien usa la app no contacta con terceros
 * y no les envía su IP (privacidad desde el diseño, igual que la fuente autoalojada).
 * Se respetan las normas de uso: User-Agent identificable, 1 petición/s a Nominatim y caché.
 */
import { config } from '../../config.ts';
import { isGoogleMapsHost, SHORT_HOSTS } from './parse.ts';

const USER_AGENT = `UCE-App/0.2 (+${config.appUrl})`;
const TIMEOUT_MS = 8000;

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
let fetcher: Fetcher = (url, init) => fetch(url, init);

/** Solo para pruebas: sustituye las peticiones externas por respuestas falsas. */
export function setExternalFetch(f: Fetcher | null) {
  fetcher = f ?? ((url, init) => fetch(url, init));
}

async function get(url: string, init: RequestInit = {}) {
  return fetcher(url, {
    ...init,
    headers: { 'user-agent': USER_AGENT, 'accept-language': 'es', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

// ---------- Caché pequeña en memoria ----------
class Cache<V> {
  private map = new Map<string, { value: V; expires: number }>();
  private max: number;
  private ttlMs: number;
  constructor(max: number, ttlMs: number) {
    this.max = max;
    this.ttlMs = ttlMs;
  }
  get(key: string) {
    const hit = this.map.get(key);
    if (!hit || hit.expires < Date.now()) return undefined;
    this.map.delete(key);
    this.map.set(key, hit); // más reciente al final
    return hit.value;
  }
  set(key: string, value: V) {
    this.map.set(key, { value, expires: Date.now() + this.ttlMs });
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }
}

// ---------- Búsqueda de lugares (Nominatim) ----------
export interface Place {
  label: string;
  name: string;
  zone: string;
  address: string;
  lat: number;
  lng: number;
  wikidata: string | null;
}

const searchCache = new Cache<Place[]>(500, 24 * 3600_000);
let nominatimQueue: Promise<unknown> = Promise.resolve();
let lastNominatim = 0;

/** Nominatim exige como máximo 1 petición por segundo: se encolan. */
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = nominatimQueue.then(async () => {
    const wait = lastNominatim + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastNominatim = Date.now();
    return fn();
  });
  nominatimQueue = run.catch(() => {});
  return run;
}

export async function searchPlaces(query: string): Promise<Place[]> {
  const key = query.toLowerCase();
  const cached = searchCache.get(key);
  if (cached) return cached;

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    limit: '6',
    countrycodes: 'es',
    addressdetails: '1',
    extratags: '1',
    'accept-language': 'es',
  }).toString();

  const res = await throttled(() => get(url.toString()));
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const rows = (await res.json()) as any[];
  const places = rows.map((r): Place => {
    const a = r.address ?? {};
    const road = [a.road ?? a.pedestrian ?? a.square ?? a.footway, a.house_number].filter(Boolean).join(' ');
    const name = r.name || road || String(r.display_name).split(',')[0];
    return {
      label: String(r.display_name),
      name,
      zone: a.suburb ?? a.neighbourhood ?? a.city_district ?? a.quarter ?? a.town ?? a.village ?? a.city ?? '',
      address: [name !== road ? name : '', road, a.city ?? a.town ?? a.village].filter(Boolean).join(', '),
      lat: Number(r.lat),
      lng: Number(r.lon),
      wikidata: /^Q\d+$/.test(r.extratags?.wikidata ?? '') ? r.extratags.wikidata : null,
    };
  });
  searchCache.set(key, places);
  return places;
}

// ---------- Enlaces cortos de Google Maps ----------
const ALLOWED_REDIRECT = (host: string) => SHORT_HOSTS.has(host) || isGoogleMapsHost(host);

/** Sigue las redirecciones de un enlace corto, solo por dominios de Google (evita SSRF). */
export async function resolveShortLink(start: string): Promise<string> {
  let current = start;
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(current);
    if (u.protocol !== 'https:' || !ALLOWED_REDIRECT(u.hostname)) throw new Error('Redirección no permitida');
    if (!SHORT_HOSTS.has(u.hostname)) return current; // ya es un enlace largo de Google Maps
    const res = await get(current, { redirect: 'manual' });
    const location = res.headers.get('location');
    if (!location || res.status < 300 || res.status >= 400) throw new Error('El enlace corto no redirige');
    current = new URL(location, current).toString();
  }
  throw new Error('Demasiadas redirecciones');
}

// ---------- Teselas de mapa (OpenStreetMap) ----------
const tileCache = new Cache<Buffer>(1500, 7 * 24 * 3600_000);

export async function getTile(z: number, x: number, y: number): Promise<Buffer> {
  const key = `${z}/${x}/${y}`;
  const cached = tileCache.get(key);
  if (cached) return cached;
  const res = await get(`https://tile.openstreetmap.org/${key}.png`);
  if (!res.ok) throw new Error(`OSM ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  tileCache.set(key, buf);
  return buf;
}

// ---------- Foto del lugar (Wikidata → Wikimedia Commons) ----------
export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp';

/** Tipo real según los primeros bytes (no nos fiamos de la cabecera ni de la extensión). */
export function detectImageType(buf: Buffer): ImageType | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

export async function fetchPlacePhoto(wikidata: string): Promise<{ contentType: ImageType; bytes: Buffer; creditUrl: string } | null> {
  const claims = await get(
    `https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&property=P18&entity=${encodeURIComponent(wikidata)}`,
  );
  if (!claims.ok) return null;
  const file: string | undefined = (await claims.json())?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
  if (!file) return null;

  const name = encodeURIComponent(file.replace(/ /g, '_'));
  const img = await get(`https://commons.wikimedia.org/wiki/Special:FilePath/${name}?width=800`);
  if (!img.ok) return null;
  const bytes = Buffer.from(await img.arrayBuffer());
  const contentType = detectImageType(bytes);
  if (!contentType || bytes.length > 3_000_000) return null;
  return { contentType, bytes, creditUrl: `https://commons.wikimedia.org/wiki/File:${name}` };
}
