import type { ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { tileUrl, worldPixel } from '../lib/geo';
import s from './PlaceImage.module.css';

const W = 640;
const H = 320;

/**
 * Imagen de referencia de un lugar: la foto (si la hay) o un trozo de mapa con un marcador.
 * El mapa es un SVG con teselas posicionadas por atributos (sin estilos en línea: la CSP los prohíbe).
 */
export function PlaceImage({
  lat,
  lng,
  photo,
  alt,
  size = 'card',
  href,
}: {
  lat: number | null;
  lng: number | null;
  photo?: { url: string; creditUrl: string } | null;
  alt: string;
  size?: 'card' | 'large';
  /** Si se indica, la imagen enlaza ahí (p. ej. Google Maps), en otra pestaña o en la app del móvil. */
  href?: string | null;
}) {
  const cls = `${s.frame} ${size === 'large' ? s.large : s.card}`;
  // En la tarjeta (que ya es un enlace) el crédito va como texto: no se pueden anidar enlaces.
  // En la ficha (tamaño grande) sí enlaza a la autoría y la licencia.
  const credit = (href: string, text: string) =>
    size === 'large' ? (
      <a href={href} target="_blank" rel="noreferrer">
        {text}
      </a>
    ) : (
      <span>{text}</span>
    );

  // Solo la imagen es enlace (el crédito tiene su propio enlace: no se pueden anidar).
  const linked = (node: ReactNode) =>
    href ? (
      <a href={href} target="_blank" rel="noreferrer" className={s.mapLink} aria-label={`Abrir ${alt} en Google Maps (se abre fuera de la app)`}>
        {node}
        <span className={s.mapBadge} aria-hidden>
          <ExternalLink size={16} /> Abrir en Google Maps
        </span>
      </a>
    ) : (
      node
    );

  if (photo) {
    return (
      <figure className={cls}>
        {linked(<img src={photo.url} alt={alt} loading="lazy" className={s.photo} />)}
        <figcaption className={s.credit}>{credit(photo.creditUrl, 'Foto: Wikimedia Commons')}</figcaption>
      </figure>
    );
  }
  if (lat === null || lng === null) return null;

  const zoom = 16;
  const c = worldPixel(lat, lng, zoom);
  const x0 = Math.floor((c.x - W / 2) / 256);
  const x1 = Math.floor((c.x + W / 2) / 256);
  const y0 = Math.floor((c.y - H / 2) / 256);
  const y1 = Math.floor((c.y + H / 2) / 256);
  const tiles: { x: number; y: number }[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push({ x, y });

  return (
    <figure className={cls}>
      {linked(
      <svg
        className={s.map}
        viewBox={`${c.x - W / 2} ${c.y - H / 2} ${W} ${H}`}
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label={`Mapa: ${alt}`}
      >
        {tiles.map((t) => (
          <image key={`${t.x}-${t.y}`} href={tileUrl(zoom, t.x, t.y)} x={t.x * 256} y={t.y * 256} width={256} height={256} />
        ))}
        <g transform={`translate(${c.x} ${c.y})`}>
          <path d="M0 0 C -6 -10 -14 -16 -14 -26 A 14 14 0 1 1 14 -26 C 14 -16 6 -10 0 0 Z" className={s.pin} />
          <circle cx="0" cy="-26" r="5" className={s.pinDot} />
        </g>
      </svg>,
      )}
      <figcaption className={s.credit}>{credit('https://www.openstreetmap.org/copyright', '© OpenStreetMap')}</figcaption>
    </figure>
  );
}
