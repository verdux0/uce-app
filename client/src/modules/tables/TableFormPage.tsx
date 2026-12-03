import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useToast } from '../../components/Toast';
import { Alert, Button, Card, Checkbox, LoadError, Loading, PageHeader, TextArea, TextField, ui } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { fromLocalInput, toLocalInput } from '../../lib/dates';
import { useForm } from '../../lib/useForm';
import { useQuery } from '../../lib/useQuery';
import { tablesApi, type FunctionKey, type TableInput } from './api';
import { toolsApi } from '../tools/api';
import { LocationPicker } from './LocationPicker';
import s from './tables.module.css';

const empty = {
  name: '',
  description: '',
  zone: '',
  address: '',
  lat: '',
  lng: '',
  mapsUrl: '',
  wikidata: '',
  startsAt: '',
  endsAt: '',
  maxAttendees: '10',
};

const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

/** Crear y editar mesa: el mismo formulario. */
export function TableFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const form = useForm(empty);
  const existing = useQuery(() => (id ? tablesApi.get(id) : Promise.resolve(null)), [id]);
  const types = useQuery(() => tablesApi.functionTypes(), []);
  // Campañas que se pueden elegir. Si las firmas están desactivadas, la lista puede no cargar.
  const campaigns = useQuery(() => toolsApi.campaigns().catch(() => []), []);
  // Funciones activas. Por defecto, una mesa nueva recoge contactos.
  const [active, setActive] = useState<Set<FunctionKey>>(() => new Set(['contacts']));
  const [campaignId, setCampaignId] = useState('');

  useEffect(() => {
    const t = existing.data;
    if (!t) return;
    form.setValues({
      name: t.name,
      description: t.description,
      zone: t.zone,
      address: t.address,
      lat: t.lat?.toString() ?? '',
      lng: t.lng?.toString() ?? '',
      // Solo el enlace que guardó alguien (no el generado a partir de las coordenadas).
      mapsUrl: t.mapsUrl && !t.mapsUrl.includes('api=1&query=') ? t.mapsUrl : '',
      wikidata: t.wikidata ?? '',
      startsAt: toLocalInput(t.startsAt),
      endsAt: toLocalInput(t.endsAt),
      maxAttendees: String(t.maxAttendees),
    });
    setActive(new Set(t.functions.map((f) => f.key)));
    setCampaignId(t.functions.find((f) => f.key === 'signatures')?.campaign?.id ?? '');
  }, [existing.data]);

  const toggle = (key: FunctionKey, on: boolean) =>
    setActive((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  // La campaña actual de la mesa siempre aparece, aunque ya esté cerrada.
  const current = existing.data?.functions.find((f) => f.key === 'signatures')?.campaign;
  const campaignOptions = [
    ...(current && !campaigns.data?.some((c) => c.id === current.id) ? [{ id: current.id, name: current.name }] : []),
    ...(campaigns.data ?? []).map((c) => ({ id: c.id, name: c.name })),
  ];

  const onSubmit = form.submit(async (v) => {
    // Misma regla que el servidor: firmas exige campaña (se avisa antes de enviar).
    if (active.has('signatures') && !campaignId) {
      throw new ApiError(400, 'validation', 'Elige la campaña para la que se recogen firmas.', {
        campaignId: 'Para recoger firmas hay que elegir una campaña.',
      });
    }
    const input: TableInput = {
      name: v.name,
      description: v.description,
      zone: v.zone,
      address: v.address,
      lat: numOrNull(v.lat),
      lng: numOrNull(v.lng),
      mapsUrl: v.mapsUrl || null,
      wikidata: v.wikidata || null,
      startsAt: fromLocalInput(v.startsAt),
      endsAt: fromLocalInput(v.endsAt),
      maxAttendees: Number(v.maxAttendees),
      functions: (types.data ?? [])
        .filter((t) => active.has(t.key))
        .map((t) => ({ key: t.key, campaignId: t.requiresCampaign ? campaignId || null : null })),
    };
    const saved = id ? await tablesApi.update(id, input) : await tablesApi.create(input);
    toast({ message: editing ? 'Cambios guardados.' : 'Mesa creada.' });
    navigate(`/mesas/${saved.id}`, { replace: true });
  });

  const back = editing ? { to: `/mesas/${id}`, label: 'Volver a la mesa' } : { to: '/mesas', label: 'Mesas' };
  const title = editing ? 'Editar mesa' : 'Nueva mesa';

  if (editing && existing.loading) return <Loading />;
  if (editing && existing.error) {
    return (
      <>
        <PageHeader title={title} back={back} />
        <LoadError message={existing.error.message} onRetry={existing.reload} />
      </>
    );
  }

  const fieldErrors = form.error ? Object.keys(form.error.fields).length : 0;

  return (
    <>
      <PageHeader title={title} back={back} />
      <Card>
        <form className={s.formGrid} onSubmit={onSubmit} noValidate>
          {form.error && (
            <Alert tone="error">
              {fieldErrors ? 'Revisa los campos marcados en rojo.' : form.error.message}
            </Alert>
          )}
          <TextField label="Nombre de la mesa" placeholder="Ej.: Mesa informativa en la plaza" {...form.field('name')} />
          <div className={s.twoCols}>
            <TextField label="Empieza" type="datetime-local" {...form.field('startsAt')} />
            <TextField label="Termina" type="datetime-local" {...form.field('endsAt')} />
          </div>
          <TextField
            label="Plazas"
            type="number"
            inputMode="numeric"
            min={1}
            max={1000}
            hint="Cuántas personas pueden asistir como máximo."
            {...form.field('maxAttendees')}
          />
          <fieldset className={s.functions}>
            <legend>
              <h2>Funciones de la mesa</h2>
            </legend>
            <p className={ui.muted}>La mesa solo mostrará los botones de lo que marques.</p>
            {types.loading && !types.data ? (
              <Loading />
            ) : (
              types.data?.map((t) => (
                <div key={t.key}>
                  <Checkbox
                    label={t.name}
                    hint={t.description}
                    checked={active.has(t.key)}
                    onChange={(e) => toggle(t.key, e.target.checked)}
                  />
                  {t.requiresCampaign && active.has(t.key) && (
                    <div className={s.functionCampaign}>
                      <label className={ui.stack}>
                        <strong>Campaña (obligatoria)</strong>
                        <select
                          className={`${ui.input} ${form.error?.fields.campaignId ? ui.inputInvalid : ''}`}
                          value={campaignId}
                          onChange={(e) => setCampaignId(e.target.value)}
                          aria-invalid={form.error?.fields.campaignId ? true : undefined}
                        >
                          <option value="">Elige una campaña…</option>
                          {campaignOptions.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {form.error?.fields.campaignId && <p className={ui.fieldError}>{form.error.fields.campaignId}</p>}
                      {!campaigns.loading && campaignOptions.length === 0 && (
                        <Alert tone="warning">
                          No hay campañas activas. Crea una en Administración → Campañas de firmas antes de activar las firmas.
                        </Alert>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </fieldset>
          <LocationPicker
            value={form.values}
            onChange={(patch) => form.setValues((v) => ({ ...v, ...patch }))}
            errors={form.error?.fields ?? {}}
          />
          <TextField label="Zona" optional placeholder="Ej.: Centro, Universidad…" {...form.field('zone')} />
          <TextField label="Dirección o punto de encuentro" optional {...form.field('address')} />
          <TextArea label="Descripción" optional {...form.field('description')} />
          <Button type="submit" size="large" block loading={form.submitting}>
            {editing ? 'Guardar cambios' : 'Crear mesa'}
          </Button>
        </form>
      </Card>
    </>
  );
}
