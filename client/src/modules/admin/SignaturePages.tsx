import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ImageUp, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../components/Toast';
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  Checkbox,
  EmptyState,
  LoadError,
  Loading,
  PageHeader,
  TextArea,
  TextField,
  ui,
} from '../../components/ui';
import { ApiError } from '../../lib/api';
import { formatDateTime } from '../../lib/dates';
import { useForm } from '../../lib/useForm';
import { useQuery } from '../../lib/useQuery';
import type { FormField } from '../tools/api';
import { CampaignCard, GoalProgress } from '../tools/CampaignCard';
import c from '../tools/campaign.module.css';
import { prepareImage } from '../../lib/images';
import { METHOD_LABEL, phase3Api, REVIEW_LABEL, type SignatureRow } from './api';
import s from './admin.module.css';

const reviewTone = (st: SignatureRow['reviewStatus']) => (st === 'valid' ? 'active' : st === 'rejected' ? 'finished' : 'upcoming');

/**
 * Listado de firmas: sin el contenido del formulario (ese solo se ve en el detalle, y queda registrado).
 * Filtrado por campaña es el registro completo de la campaña: todas sus firmas, de cualquier mesa,
 * con quién y cuándo las registró. (?campana=<id> llega desde la ficha de la campaña.)
 */
export function SignaturesPage() {
  const [params, setParams] = useSearchParams();
  const campaignId = params.get('campana') ?? '';
  const setCampaignId = (v: string) => setParams(v ? { campana: v } : {}, { replace: true });
  const campaigns = useQuery(() => phase3Api.campaigns(), []);
  const list = useQuery(() => phase3Api.signatures(campaignId), [campaignId]);
  const back = { to: '/admin', label: 'Administración' };

  if (list.error?.code === 'feature_disabled') {
    return (
      <>
        <PageHeader title="Firmas" back={back} />
        <Alert tone="info">La recogida de firmas está desactivada (Administración → Ajustes).</Alert>
      </>
    );
  }

  return (
    <div className={ui.stack}>
      <PageHeader title="Firmas" back={back} />
      <label className={ui.stack}>
        <strong>Campaña</strong>
        <select className={ui.input} value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
          <option value="">Todas</option>
          {campaigns.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {list.loading && !list.data ? (
        <Loading />
      ) : list.error ? (
        <LoadError message={list.error.message} onRetry={list.reload} />
      ) : list.data?.signatures.length ? (
        <>
          <p className={ui.muted}>
            {list.data.total} {list.data.total === 1 ? 'firma' : 'firmas'}
            {list.data.total > list.data.signatures.length && ` (se muestran las ${list.data.signatures.length} más recientes; el resto, en Consultar datos)`}
          </p>
          <ul className={ui.list}>
            {list.data.signatures.map((r) => (
              <li key={r.id}>
                <Card to={`/admin/firmas/${r.id}`}>
                  <div className={s.userRow}>
                    <strong>{r.campaignName}</strong>
                    <Badge tone={reviewTone(r.reviewStatus)}>{REVIEW_LABEL[r.reviewStatus]}</Badge>
                  </div>
                  <p className={ui.muted}>
                    {formatDateTime(r.createdAt)} · {METHOD_LABEL[r.method]}
                    {r.tableName && ` · ${r.tableName}`}
                    {r.createdByName && ` · registra ${r.createdByName}`}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <EmptyState title="Todavía no hay firmas." />
      )}
    </div>
  );
}

export function SignatureDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const q = useQuery(() => phase3Api.signature(id), [id]);
  const back = { to: '/admin/firmas', label: 'Firmas' };

  if (q.loading && !q.data) return <Loading />;
  if (q.error || !q.data) {
    return (
      <>
        <PageHeader title="Firma" back={back} />
        <LoadError message={q.error?.message ?? 'No se ha podido cargar.'} onRetry={q.reload} />
      </>
    );
  }
  const sig = q.data;
  const review = async (st: SignatureRow['reviewStatus']) => {
    try {
      await phase3Api.review(id, st);
      toast({ message: `Marcada como ${REVIEW_LABEL[st].toLowerCase()}.` });
      q.reload();
    } catch (e) {
      toast({ tone: 'error', message: e instanceof ApiError ? e.message : 'Algo ha fallado.' });
    }
  };

  const show = (v: unknown) => (v === true ? 'Sí' : v === undefined || v === '' ? '—' : String(v));

  return (
    <div className={ui.stack}>
      <PageHeader title={sig.campaignName} back={back} subtitle={<Badge tone={reviewTone(sig.reviewStatus)}>{REVIEW_LABEL[sig.reviewStatus]}</Badge>} />
      <Alert tone="info">Esta consulta queda registrada.</Alert>
      <Card>
        <dl className={s.dataList}>
          <dt>Fecha</dt>
          <dd>{sig.date}</dd>
          <dt>Método</dt>
          <dd>{METHOD_LABEL[sig.method]}</dd>
          <dt>Mesa</dt>
          <dd>{sig.tableName ?? '—'}</dd>
          <dt>Persona</dt>
          <dd>{sig.personName ?? 'Sin vincular'}</dd>
          {sig.formSchema.map((f) => (
            <FieldValue key={f.key} label={f.label} value={show(sig.data[f.key])} />
          ))}
        </dl>
      </Card>
      {can('signatures.manage') && (
        <div className={ui.row}>
          <Button variant="secondary" onClick={() => review('valid')} disabled={sig.reviewStatus === 'valid'}>
            Marcar válida
          </Button>
          <Button variant="danger" onClick={() => review('rejected')} disabled={sig.reviewStatus === 'rejected'}>
            Rechazar
          </Button>
          <Button variant="ghost" onClick={() => review('pending')} disabled={sig.reviewStatus === 'pending'}>
            Pendiente
          </Button>
        </div>
      )}
    </div>
  );
}

function FieldValue({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

// ---------- Campañas ----------

export function CampaignsPage() {
  const q = useQuery(() => phase3Api.campaigns(), []);
  return (
    <div className={ui.stack}>
      <PageHeader title="Campañas de firmas" back={{ to: '/admin', label: 'Administración' }} />
      <ButtonLink to="/admin/campanas/nueva" icon={<Plus size={20} aria-hidden />}>
        Nueva campaña
      </ButtonLink>
      {q.loading && !q.data ? (
        <Loading />
      ) : q.error ? (
        <LoadError message={q.error.message} onRetry={q.reload} />
      ) : q.data?.length ? (
        <ul className={ui.list}>
          {q.data.map((c) => (
            <li key={c.id}>
              <CampaignCard campaign={c} to={`/admin/campanas/${c.id}`} />
              <p className={ui.muted}>
                {c.formSchema.length} campos · {c.signatureCount} firmas
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Todavía no hay campañas." />
      )}
    </div>
  );
}

const TYPE_LABEL: Record<FormField['type'], string> = { text: 'Texto', number: 'Número', date: 'Fecha', checkbox: 'Casilla' };

const keyFrom = (label: string, taken: string[]) => {
  const base =
    label
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/^(\d)/, 'c_$1')
      .slice(0, 30) || 'campo';
  let k = base;
  for (let i = 2; taken.includes(k); i++) k = `${base}_${i}`;
  return k;
};

/** Crear o editar campaña con su formulario (prompt maestro §4.2: ninguna pide más datos de los necesarios). */
export function CampaignEditPage() {
  const { id = 'nueva' } = useParams();
  const isNew = id === 'nueva';
  const navigate = useNavigate();
  const toast = useToast();
  const q = useQuery(() => phase3Api.campaigns(), []);
  const existing = q.data?.find((c) => c.id === id);
  const { can } = useAuth();
  const form = useForm({ name: '', description: '', status: 'active' as 'active' | 'closed', startsOn: '', endsOn: '', goal: '' });
  const [fields, setFields] = useState<FormField[]>([]);
  // Portada: la nueva imagen (ya reducida) se sube al guardar; en una campaña nueva, justo después de crearla.
  const [cover, setCover] = useState<{ blob: Blob; preview: string } | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);

  useEffect(() => {
    if (!existing) return;
    form.setValues({
      name: existing.name,
      description: existing.description,
      status: existing.status,
      startsOn: existing.startsOn ?? '',
      endsOn: existing.endsOn ?? '',
      goal: existing.goal === null ? '' : String(existing.goal),
    });
    setFields(existing.formSchema);
  }, [existing?.id]);

  useEffect(() => () => {
    if (cover) URL.revokeObjectURL(cover.preview);
  }, [cover]);

  const pickCover = async (file: File | undefined) => {
    setCoverError(null);
    if (!file) return;
    try {
      const blob = await prepareImage(file);
      setCover({ blob, preview: URL.createObjectURL(blob) });
      setRemoveCover(false);
    } catch (e) {
      setCoverError((e as Error).message);
    }
  };

  const back = { to: '/admin/campanas', label: 'Campañas' };
  if (q.loading && !q.data) return <Loading />;
  if (!isNew && !existing) return <LoadError message="Esta campaña no existe." />;

  const update = (i: number, patch: Partial<FormField>) => setFields(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const addField = () =>
    setFields([...fields, { key: keyFrom('campo', fields.map((f) => f.key)), label: '', type: 'text', required: false }]);

  const save = form.submit(async (v) => {
    const schema = fields.map((f, i) => ({
      ...f,
      key: existing?.formSchema.find((e) => e.key === f.key) ? f.key : keyFrom(f.label, fields.slice(0, i).map((x) => x.key)),
    }));
    const goal = v.goal.trim() === '' ? null : Number(v.goal);
    const body = { ...v, goal, startsOn: v.startsOn || null, endsOn: v.endsOn || null, formSchema: schema };
    const saved = isNew ? await phase3Api.createCampaign(body) : await phase3Api.updateCampaign(id, body);
    if (cover) await phase3Api.uploadCover(saved.id, cover.blob);
    else if (removeCover) await phase3Api.deleteCover(saved.id);
    toast({ message: isNew ? 'Campaña creada.' : 'Campaña guardada.' });
    navigate('/admin/campanas');
  });

  return (
    <div className={ui.stack}>
      <PageHeader title={isNew ? 'Nueva campaña' : existing!.name} back={back} />
      {existing && (
        <Card>
          <div className={ui.stack}>
            {existing.goal !== null ? (
              <GoalProgress count={existing.signatureCount} goal={existing.goal} />
            ) : (
              <p>
                <strong>{existing.signatureCount}</strong> firmas recogidas.
              </p>
            )}
            {can('signatures.view') && (
              <Link to={`/admin/firmas?campana=${existing.id}`}>Ver el registro completo de firmas (de todas las mesas)</Link>
            )}
          </div>
        </Card>
      )}
      <Card>
        <form className={ui.stack} onSubmit={save} noValidate>
          {form.error && <Alert tone="error">{Object.keys(form.error.fields).length ? 'Revisa los campos marcados.' : form.error.message}</Alert>}
          <TextField label="Nombre" {...form.field('name')} />
          <TextArea label="Descripción" optional {...form.field('description')} />
          <TextField
            label="Objetivo de firmas"
            optional
            type="number"
            inputMode="numeric"
            min={1}
            hint="Se muestra como barra de progreso en la tarjeta de la campaña."
            {...form.field('goal')}
          />
          <div className={s.fieldRow}>
            <TextField label="Empieza" optional type="date" hint="Sin fecha: desde ya." {...form.field('startsOn')} />
            <TextField label="Termina" optional type="date" hint="Sin fecha: hasta cerrarla." {...form.field('endsOn')} />
          </div>
          <Checkbox
            label="Campaña activa"
            hint="Aparece en el inicio y, dentro de sus fechas, en la herramienta «Firma» de las mesas."
            checked={form.values.status === 'active'}
            onChange={(e) => form.set('status', e.target.checked ? 'active' : 'closed')}
          />

          <h2>Portada</h2>
          <div className={c.coverEdit}>
            {cover ? (
              <img src={cover.preview} alt="Vista previa de la portada" className={c.coverPreview} />
            ) : existing?.coverUrl && !removeCover ? (
              <img src={existing.coverUrl} alt="Portada actual" className={c.coverPreview} />
            ) : (
              <p className={ui.muted}>Sin portada. Se verá en la tarjeta de la campaña en el inicio.</p>
            )}
            <div className={ui.row}>
              <label className={`${c.fileLabel} ${ui.button} ${ui.secondary}`}>
                <ImageUp size={20} aria-hidden />
                {cover || existing?.coverUrl ? 'Cambiar imagen' : 'Elegir imagen'}
                <input type="file" accept="image/*" onChange={(e) => pickCover(e.target.files?.[0])} />
              </label>
              {(cover || (existing?.coverUrl && !removeCover)) && (
                <Button
                  variant="ghost"
                  icon={<Trash2 size={20} aria-hidden />}
                  onClick={() => {
                    setCover(null);
                    setRemoveCover(true);
                  }}
                >
                  Quitar portada
                </Button>
              )}
            </div>
            <p className={ui.muted}>La imagen se reduce antes de subirla y se le quitan los datos ocultos (como la ubicación GPS de la foto).</p>
            {coverError && <Alert tone="error">{coverError}</Alert>}
          </div>

          <h2>Formulario</h2>
          <Alert tone="info">
            Pide solo los datos imprescindibles. No añadas campos de DNI: la app rechaza DNI/NIE completos.
          </Alert>
          {fields.map((f, i) => (
            <div key={i} className={s.fieldRow}>
              <TextField label={`Campo ${i + 1}`} value={f.label} onChange={(e) => update(i, { label: e.target.value })} />
              <label className={ui.stack}>
                <strong>Tipo</strong>
                <select className={ui.input} value={f.type} onChange={(e) => update(i, { type: e.target.value as FormField['type'] })}>
                  {Object.entries(TYPE_LABEL).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <Checkbox label="Obligatorio" checked={f.required} onChange={(e) => update(i, { required: e.target.checked })} />
              <Button variant="ghost" aria-label={`Quitar campo ${i + 1}`} icon={<Trash2 size={20} aria-hidden />} onClick={() => setFields(fields.filter((_, j) => j !== i))}>
                Quitar
              </Button>
            </div>
          ))}
          <Button variant="secondary" icon={<Plus size={20} aria-hidden />} onClick={addField} disabled={fields.length >= 20}>
            Añadir campo
          </Button>
          <Button type="submit" size="large" block loading={form.submitting}>
            {isNew ? 'Crear campaña' : 'Guardar campaña'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
