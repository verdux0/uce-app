import { useEffect, useState } from 'react';
import { ChevronRight, Search, UserPlus } from 'lucide-react';
import { Alert, Button, Card, Checkbox, TextField, ui } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { useForm } from '../../lib/useForm';
import { UCE_LINKS } from '../contact/links';
import { toolsApi, type PersonMatch } from './api';
import s from './tools.module.css';

export interface Picked {
  person: { id: string; name: string };
  /** Registro en la mesa (para «Deshacer»); null si ya estaba registrada. */
  recordId: string | null;
  alreadyRegistered: boolean;
}

/**
 * Buscar → ver coincidencias → elegir ficha o crear nueva (prompt maestro §4.1).
 * Al elegir o crear, la persona queda registrada en la mesa.
 */
export function PersonPicker({ tableId, onPicked }: { tableId: string; onPicked: (p: Picked) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PersonMatch[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);

  // Búsqueda con una pequeña espera para no lanzar una petición por cada letra.
  useEffect(() => {
    if (q.trim().length < 2) {
      setResults(null);
      return;
    }
    const t = setTimeout(() => {
      toolsApi
        .searchPeople(tableId, q.trim())
        .then((r) => {
          setResults(r);
          setSearchError(null);
        })
        .catch((e) => setSearchError(e instanceof ApiError ? e.message : 'No se ha podido buscar.'));
    }, 300);
    return () => clearTimeout(t);
  }, [q, tableId]);

  const pick = async (personId: string) => {
    setBusy(true);
    try {
      onPicked(await toolsApi.addPerson(tableId, { personId }));
    } catch (e) {
      setSearchError(e instanceof ApiError ? e.message : 'Algo ha fallado.');
    } finally {
      setBusy(false);
    }
  };

  if (creating) {
    return <NewPersonForm tableId={tableId} initialName={/\d/.test(q) ? '' : q} onPicked={onPicked} onCancel={() => setCreating(false)} />;
  }

  return (
    <div className={s.section}>
      <TextField
        label="Buscar persona"
        hint="Escribe el nombre, el teléfono o el correo."
        type="search"
        autoComplete="off"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        optional
        autoFocus
      />
      {searchError && <Alert tone="error">{searchError}</Alert>}
      {results && (
        <>
          <p className={ui.muted} aria-live="polite">
            {results.length ? `${results.length} ${results.length === 1 ? 'coincidencia' : 'coincidencias'}` : 'Nadie coincide.'}
          </p>
          <ul className={s.results}>
            {results.map((p) => (
              <li key={p.id}>
                <button type="button" className={s.result} onClick={() => pick(p.id)} disabled={busy}>
                  <span>
                    <strong>{p.name}</strong>
                    {p.hint && (
                      <>
                        <br />
                        <span className={ui.muted}>{p.hint}</span>
                      </>
                    )}
                  </span>
                  <ChevronRight size={22} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {!results && q.trim().length < 2 && (
        <p className={ui.muted}>
          <Search size={16} aria-hidden /> Busca primero para no crear la misma persona dos veces.
        </p>
      )}
      <Button variant="secondary" icon={<UserPlus size={20} aria-hidden />} onClick={() => setCreating(true)}>
        Crear persona nueva
      </Button>
    </div>
  );
}

function NewPersonForm({
  tableId,
  initialName,
  onPicked,
  onCancel,
}: {
  tableId: string;
  initialName: string;
  onPicked: (p: Picked) => void;
  onCancel: () => void;
}) {
  const form = useForm({ name: initialName, phone: '', email: '', location: '', consent: false });
  const [candidates, setCandidates] = useState<PersonMatch[] | null>(null);

  const save = (confirmNew: boolean) =>
    form.submit(async (v) => {
      try {
        onPicked(await toolsApi.addPerson(tableId, { ...v, confirmNew }));
      } catch (e) {
        if (e instanceof ApiError && e.code === 'possible_duplicate') {
          setCandidates((e.details.candidates as PersonMatch[] | undefined) ?? []);
          return;
        }
        throw e;
      }
    });

  const pickExisting = async (id: string) => onPicked(await toolsApi.addPerson(tableId, { personId: id }));

  if (candidates) {
    return (
      <div className={s.section}>
        <Alert tone="warning">
          <strong>Puede que ya esté registrada.</strong> Comprueba si es alguna de estas personas.
        </Alert>
        <ul className={s.results}>
          {candidates.map((p) => (
            <li key={p.id}>
              <button type="button" className={s.result} onClick={() => pickExisting(p.id)}>
                <span>
                  <strong>Sí, es {p.name}</strong>
                  <br />
                  <span className={ui.muted}>{p.hint}</span>
                </span>
                <ChevronRight size={22} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <Button variant="secondary" loading={form.submitting} onClick={save(true)}>
          No, es otra persona: crearla
        </Button>
      </div>
    );
  }

  return (
    <Card>
      <form className={s.section} onSubmit={save(false)} noValidate>
        <h2>Persona nueva</h2>
        {form.error && !Object.keys(form.error.fields).length && <Alert tone="error">{form.error.message}</Alert>}
        <TextField label="Nombre" autoComplete="off" {...form.field('name')} />
        <TextField label="Teléfono" optional type="tel" inputMode="tel" autoComplete="off" {...form.field('phone')} />
        <TextField label="Correo" optional type="email" inputMode="email" autoComplete="off" {...form.field('email')} />
        <TextField label="Localidad o barrio" optional autoComplete="off" {...form.field('location')} />
        <div>
          <Checkbox
            label="La persona da su consentimiento para que UCE guarde estos datos y le envíe información"
            checked={form.values.consent}
            onChange={(e) => form.set('consent', e.target.checked)}
          />
          {form.error?.fields.consent && <Alert tone="error">{form.error.fields.consent}</Alert>}
          <p className={ui.muted}>
            Pide solo los datos que hagan falta. Si pregunta, explícale la{' '}
            <a href={UCE_LINKS.privacy} target="_blank" rel="noreferrer">
              política de privacidad de UCE
            </a>
            .
          </p>
        </div>
        <Button type="submit" size="large" block loading={form.submitting}>
          Guardar persona
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Volver a buscar
        </Button>
      </form>
    </Card>
  );
}
