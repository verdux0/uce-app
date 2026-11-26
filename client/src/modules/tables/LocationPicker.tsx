import { useState } from 'react';
import { ChevronRight, Link2, MapPin, Search, X } from 'lucide-react';
import { PlaceImage } from '../../components/PlaceImage';
import { Alert, Button, TextField, ui } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { geoApi, parseMapsLink, type Place } from '../../lib/geo';
import s from './tables.module.css';
import t from '../tools/tools.module.css';

export interface LocationValue {
  lat: string;
  lng: string;
  mapsUrl: string;
  wikidata: string;
  zone: string;
  address: string;
}

/**
 * Tres formas de situar la mesa, de más fácil a menos:
 * 1) buscar el lugar por nombre, 2) pegar un enlace de Google Maps, 3) coordenadas a mano.
 */
export function LocationPicker({
  value,
  onChange,
  errors,
}: {
  value: LocationValue;
  onChange: (patch: Partial<LocationValue>) => void;
  errors: Record<string, string>;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[] | null>(null);
  const [link, setLink] = useState(value.mapsUrl);
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState<'search' | 'link' | null>(null);

  const lat = value.lat === '' ? null : Number(value.lat.replace(',', '.'));
  const lng = value.lng === '' ? null : Number(value.lng.replace(',', '.'));
  const hasCoords = lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng);

  const search = async (q = query) => {
    if (q.trim().length < 3) return setMessage({ tone: 'error', text: 'Escribe al menos 3 letras.' });
    setBusy('search');
    setMessage(null);
    try {
      const places = await geoApi.search(q.trim());
      setResults(places);
      if (!places.length) setMessage({ tone: 'info', text: 'No hemos encontrado ese lugar. Prueba con la ciudad, o pega un enlace de Google Maps.' });
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof ApiError ? e.message : 'No se ha podido buscar.' });
    } finally {
      setBusy(null);
    }
  };

  const choose = (p: Place) => {
    onChange({
      lat: String(p.lat),
      lng: String(p.lng),
      wikidata: p.wikidata ?? '',
      mapsUrl: '', // el enlace anterior ya no corresponde a este lugar
      address: value.address || p.address,
      zone: value.zone || p.zone,
    });
    setLink('');
    setResults(null);
    setMessage({ tone: 'info', text: p.wikidata ? 'Lugar elegido. Al guardar buscaremos una foto de referencia.' : 'Lugar elegido.' });
  };

  const useLink = async () => {
    setMessage(null);
    const parsed = parseMapsLink(link);
    if (parsed.kind === 'coords') {
      onChange({ lat: String(parsed.lat), lng: String(parsed.lng), mapsUrl: link.trim(), wikidata: '' });
      setMessage({ tone: 'info', text: 'Ubicación leída del enlace.' });
      return;
    }
    if (parsed.kind === 'query') {
      setQuery(parsed.query);
      onChange({ mapsUrl: link.trim() });
      await search(parsed.query);
      return;
    }
    if (parsed.kind === 'invalid') return setMessage({ tone: 'error', text: parsed.reason });
    // Enlace corto de «Compartir»: lo resuelve el servidor.
    setBusy('link');
    try {
      const r = await geoApi.resolve(link.trim());
      if (r.kind === 'coords') {
        onChange({ lat: String(r.lat), lng: String(r.lng), mapsUrl: link.trim(), wikidata: '' });
        setMessage({ tone: 'info', text: 'Ubicación leída del enlace.' });
      } else {
        setQuery(r.query);
        onChange({ mapsUrl: link.trim() });
        await search(r.query);
      }
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof ApiError ? e.message : 'No se ha podido leer el enlace.' });
    } finally {
      setBusy(null);
    }
  };

  const clear = () => {
    onChange({ lat: '', lng: '', mapsUrl: '', wikidata: '' });
    setLink('');
    setMessage(null);
  };

  return (
    <fieldset className={s.location}>
      <legend>
        <h2>
          <MapPin size={22} aria-hidden /> Ubicación en el mapa <span className={ui.muted}>(opcional)</span>
        </h2>
      </legend>

      {hasCoords && (
        <div className={ui.stack}>
          <PlaceImage lat={lat} lng={lng} alt="Ubicación elegida" size="large" />
          <div className={ui.row}>
            <span className={ui.muted}>
              {lat!.toFixed(5)}, {lng!.toFixed(5)}
            </span>
            <Button variant="ghost" icon={<X size={18} aria-hidden />} onClick={clear}>
              Quitar ubicación
            </Button>
          </div>
        </div>
      )}

      <div className={s.searchRow}>
        <TextField
          label="Buscar lugar"
          hint="Ej.: «Plaza Mayor, Madrid» o «Mercado Central, Valencia»."
          optional
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              search();
            }
          }}
        />
        <Button variant="secondary" icon={<Search size={20} aria-hidden />} onClick={() => search()} loading={busy === 'search'}>
          Buscar
        </Button>
      </div>

      {results && results.length > 0 && (
        <ul className={t.results}>
          {results.map((p, i) => (
            <li key={`${p.lat},${p.lng},${i}`}>
              <button type="button" className={t.result} onClick={() => choose(p)}>
                <span>
                  <strong>{p.name}</strong>
                  <br />
                  <span className={ui.muted}>{p.label}</span>
                </span>
                <ChevronRight size={22} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className={s.searchRow}>
        <TextField
          label="O pega un enlace de Google Maps"
          hint="En Google Maps: Compartir → Copiar enlace. Se guardará para abrirlo desde la mesa."
          optional
          inputMode="url"
          value={link}
          error={errors.mapsUrl}
          onChange={(e) => setLink(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              useLink();
            }
          }}
        />
        <Button variant="secondary" icon={<Link2 size={20} aria-hidden />} onClick={useLink} loading={busy === 'link'} disabled={!link.trim()}>
          Usar enlace
        </Button>
      </div>

      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      <details>
        <summary>Escribir las coordenadas a mano</summary>
        <div className={s.twoCols}>
          <TextField label="Latitud" optional inputMode="decimal" placeholder="40.4168" value={value.lat} error={errors.lat} onChange={(e) => onChange({ lat: e.target.value, wikidata: '' })} />
          <TextField label="Longitud" optional inputMode="decimal" placeholder="-3.7038" value={value.lng} error={errors.lng} onChange={(e) => onChange({ lng: e.target.value, wikidata: '' })} />
        </div>
      </details>
      <p className={ui.muted}>
        {__DEMO__
          ? 'En esta demo las búsquedas van directamente a OpenStreetMap.'
          : 'Las búsquedas las hace el servidor de la app con OpenStreetMap: tu navegador no envía nada a terceros.'}
      </p>
    </fieldset>
  );
}
