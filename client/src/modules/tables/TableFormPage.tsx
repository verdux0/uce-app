import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useToast } from '../../components/Toast';
import { Alert, Button, Card, LoadError, Loading, PageHeader, TextArea, TextField } from '../../components/ui';
import { fromLocalInput, toLocalInput } from '../../lib/dates';
import { useForm } from '../../lib/useForm';
import { useQuery } from '../../lib/useQuery';
import { tablesApi, type TableInput } from './api';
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
  }, [existing.data]);

  const onSubmit = form.submit(async (v) => {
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
