import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Clock, ExternalLink, MapPin, Pencil, Trash2, User } from 'lucide-react';
import { useToast } from '../../components/Toast';
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  LoadError,
  Loading,
  PageHeader,
  TextArea,
  TextField,
  ui,
} from '../../components/ui';
import { ApiError } from '../../lib/api';
import { fromLocalInput, toLocalInput } from '../../lib/dates';
import { useForm } from '../../lib/useForm';
import { useQuery } from '../../lib/useQuery';
import { eventsApi, type EventInput } from './api';
import { eventWhen } from './EventBits';
import s from './events.module.css';

const empty = { title: '', category: '', description: '', startsAt: '', endsAt: '', place: '', mapsUrl: '' };

/** Crear y editar evento: categoría, fecha, lugar y descripción. */
export function EventFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const form = useForm(empty);
  const categories = useQuery(() => eventsApi.categories(), []);
  const existing = useQuery(() => (id ? eventsApi.get(id) : Promise.resolve(null)), [id]);

  useEffect(() => {
    const e = existing.data;
    if (!e) return;
    form.setValues({
      title: e.title,
      category: e.category,
      description: e.description,
      startsAt: toLocalInput(e.startsAt),
      endsAt: e.endsAt ? toLocalInput(e.endsAt) : '',
      place: e.place,
      mapsUrl: e.mapsUrl ?? '',
    });
  }, [existing.data]);

  const onSubmit = form.submit(async (v) => {
    const input: EventInput = {
      title: v.title,
      category: v.category,
      description: v.description,
      startsAt: fromLocalInput(v.startsAt),
      endsAt: v.endsAt ? fromLocalInput(v.endsAt) : null,
      place: v.place,
      mapsUrl: v.mapsUrl || null,
    };
    const saved = id ? await eventsApi.update(id, input) : await eventsApi.create(input);
    toast({ message: editing ? 'Cambios guardados.' : 'Evento creado.' });
    navigate(`/eventos/${saved.id}`, { replace: true });
  });

  const back = editing ? { to: `/eventos/${id}`, label: 'Volver al evento' } : { to: '/eventos', label: 'Eventos' };
  const title = editing ? 'Editar evento' : 'Nuevo evento';

  if ((editing && existing.loading) || (categories.loading && !categories.data)) return <Loading />;
  const loadError = existing.error ?? categories.error;
  if (loadError) {
    return (
      <>
        <PageHeader title={title} back={back} />
        <LoadError message={loadError.message} onRetry={() => (existing.reload(), categories.reload())} />
      </>
    );
  }
  const fieldErrors = form.error ? Object.keys(form.error.fields).length : 0;

  return (
    <>
      <PageHeader title={title} back={back} />
      <Card>
        <form className={s.form} onSubmit={onSubmit} noValidate>
          {form.error && <Alert tone="error">{fieldErrors ? 'Revisa los campos marcados en rojo.' : form.error.message}</Alert>}
          <label className={ui.stack}>
            <strong>Categoría</strong>
            <select
              className={`${ui.input} ${form.error?.fields.category ? ui.inputInvalid : ''}`}
              value={form.values.category}
              onChange={(e) => form.set('category', e.target.value)}
            >
              <option value="">Elige una categoría…</option>
              {categories.data?.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {form.error?.fields.category && <p className={ui.fieldError}>{form.error.fields.category}</p>}
          <TextField label="Título" placeholder="Ej.: Asamblea abierta de la agrupación" {...form.field('title')} />
          <div className={s.twoCols}>
            <TextField label="Empieza" type="datetime-local" {...form.field('startsAt')} />
            <TextField label="Termina" type="datetime-local" optional {...form.field('endsAt')} />
          </div>
          <TextField label="Lugar" optional placeholder="Ej.: Local de la agrupación" {...form.field('place')} />
          <TextField
            label="Enlace de Google Maps"
            optional
            hint="En Google Maps: Compartir → Copiar enlace."
            inputMode="url"
            {...form.field('mapsUrl')}
          />
          <TextArea label="Descripción" optional {...form.field('description')} />
          <Button type="submit" size="large" block loading={form.submitting}>
            {editing ? 'Guardar cambios' : 'Crear evento'}
          </Button>
        </form>
      </Card>
    </>
  );
}

export function EventDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const q = useQuery(() => eventsApi.get(id), [id]);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const back = { to: '/eventos', label: 'Eventos' };

  if (q.loading && !q.data) return <Loading />;
  if (q.error || !q.data) {
    return (
      <>
        <PageHeader title="Evento" back={back} />
        <LoadError message={q.error?.message ?? 'No se ha podido cargar el evento.'} onRetry={q.reload} />
      </>
    );
  }
  const e = q.data;
  const remove = async () => {
    setBusy(true);
    try {
      await eventsApi.remove(e.id);
      toast({ message: 'Evento borrado.' });
      navigate('/eventos', { replace: true });
    } catch (err) {
      toast({ tone: 'error', message: err instanceof ApiError ? err.message : 'Algo ha fallado.' });
      setBusy(false);
    }
  };

  return (
    <div className={ui.stack}>
      <PageHeader title={e.title} back={back} subtitle={<Badge tone="upcoming">{e.categoryName}</Badge>} />
      <Card>
        <div className={ui.stack}>
          <span className={s.meta}>
            <Clock size={20} aria-hidden /> {eventWhen(e)}
          </span>
          {e.place && (
            <span className={s.meta}>
              <MapPin size={20} aria-hidden /> {e.place}
            </span>
          )}
          {e.createdBy && (
            <span className={s.meta}>
              <User size={20} aria-hidden /> Publica: {e.createdBy}
            </span>
          )}
          {e.description && <p className={s.description}>{e.description}</p>}
          {e.mapsUrl && (
            <a href={e.mapsUrl} target="_blank" rel="noreferrer" className={s.meta}>
              <ExternalLink size={20} aria-hidden /> Abrir en Google Maps
              <span className="visually-hidden">(se abre en otra pestaña)</span>
            </a>
          )}
        </div>
      </Card>
      {(e.can.edit || e.can.delete) && (
        <div className={ui.row}>
          {e.can.edit && (
            <ButtonLink to={`/eventos/${e.id}/editar`} variant="secondary" icon={<Pencil size={20} aria-hidden />}>
              Editar
            </ButtonLink>
          )}
          {e.can.delete && (
            <Button variant="danger" icon={<Trash2 size={20} aria-hidden />} onClick={() => setConfirm(true)}>
              Borrar
            </Button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        title="¿Borrar este evento?"
        confirmLabel="Sí, borrar"
        danger
        loading={busy}
        onCancel={() => setConfirm(false)}
        onConfirm={remove}
      >
        <p>No se puede deshacer.</p>
      </ConfirmDialog>
    </div>
  );
}
