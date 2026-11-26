import { api } from './api';
export { googleMapsUrl, parseMapsLink, type ParsedLink } from '../../../shared/maps-link.ts';

export interface Place {
  label: string;
  name: string;
  zone: string;
  address: string;
  lat: number;
  lng: number;
  wikidata: string | null;
}

export const geoApi = {
  search: (q: string) => api.get<{ places: Place[] }>(`/geo/search?q=${encodeURIComponent(q)}`).then((r) => r.places),
  /** Resuelve un enlace (también los cortos de «Compartir»). */
  resolve: (url: string) =>
    api.get<{ kind: 'coords'; lat: number; lng: number } | { kind: 'query'; query: string }>(
      `/geo/resolve?url=${encodeURIComponent(url)}`,
    ),
};

/**
 * Teselas del mapa. En la app real pasan por el servidor (caché y sin IP del usuario a terceros);
 * en la demo de GitHub Pages, que no tiene servidor, van directas a OpenStreetMap.
 */
export const tileUrl = (z: number, x: number, y: number) =>
  __DEMO__ ? `https://tile.openstreetmap.org/${z}/${x}/${y}.png` : `/api/geo/tile/${z}/${x}/${y}`;

/** Posición en píxeles del mundo (proyección Web Mercator) para un nivel de zoom. */
export function worldPixel(lat: number, lng: number, zoom: number) {
  const scale = 256 * 2 ** zoom;
  const rad = (lat * Math.PI) / 180;
  return {
    x: ((lng + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * scale,
  };
}
