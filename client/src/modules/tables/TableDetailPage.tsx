import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  ChartColumn,
  CircleCheck,
  ExternalLink,
  Clock,
  Flag,
  Hourglass,
  Info,
  LayoutGrid,
  ListChecks,
  MapPin,
  Megaphone,
  Pencil,
  PenLine,
  Settings2,
  ShoppingCart,
  Trash2,
  User,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { PlaceImage } from '../../components/PlaceImage';
import { useToast } from '../../components/Toast';
import { Alert, Button, ButtonLink, Card, Collapsible, ConfirmDialog, LoadError, Loading, PageHeader, ui } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { formatDateTime, formatDuration, formatRange } from '../../lib/dates';
import { formatEuros } from '../../lib/money';
import { toolsApi } from '../tools/api';
import { useQuery } from '../../lib/useQuery';
import { tablesApi, type FunctionKey, type Table, type TableStatus } from './api';
import { StatusBadge } from './TableBits';
import s from './tables.module.css';

const REFRESH_MS = 30_000;

export function TableDetailPage() {
  const { id = '' } = useParams();
  const toast = useToast();
  // «Deshacer» vuelve a esta misma ruta con state.refresh: se recarga el resumen.
  const refresh = (useLocation().state as { refresh?: number } | null)?.refresh;
  const q = useQuery(() => tablesApi.get(id), [id, refresh]);
  const table = q.data;
  const [busy, setBusy] = useState(false);

  // Mantiene el contador de plazas al día mientras la pantalla está abierta.
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && q.reload(), REFRESH_MS);
    return () => clearInterval(t);
  }, [q.reload]);

  const run = async (fn: () => Promise<Table>, onOk?: (t: Table) => void) => {
    setBusy(true);
    try {
      const t = await fn();
      q.setData(t);
      onOk?.(t);
    } catch (err) {
      toast({ tone: 'error', message: err instanceof ApiError ? err.message : 'Algo ha fallado.' });
      q.reload();
    } finally {
      setBusy(false);
    }
  };

  const attend = () =>
    run(
      () => tablesApi.attend(id),
      () => toast({ message: 'Te has apuntado a la mesa.', action: { label: 'Deshacer', onClick: cancel } }),
    );
  const cancel = () =>
    run(
      () => tablesApi.cancel(id),
      () => toast({ message: 'Has cancelado tu asistencia.', action: { label: 'Deshacer', onClick: attend } }),
    );

  if (q.loading && !table) return <Loading />;
  if (q.error || !table) {
    return (
      <>
        <PageHeader title="Mesa" back={{ to: '/mesas', label: 'Mesas' }} />
        <LoadError message={q.error?.message ?? 'No se ha podido cargar la mesa.'} onRetry={q.reload} />
      </>
    );
  }

  const workMode = table.attending && table.status === 'active';

  return (
    <div className={s.detail}>
      <PageHeader title={table.name} back={{ to: '/mesas', label: 'Mesas' }} subtitle={<StatusBadge status={table.status} />} />

      {workMode ? (
        <WorkMode table={table} />
      ) : (
        <AttendBox table={table} busy={busy} onAttend={attend} onCancel={cancel} />
      )}

      <TableFacts table={table} />

      {workMode && (
        <Button variant="ghost" onClick={cancel} loading={busy}>
          Cancelar mi asistencia
        </Button>
      )}

      <ManageSection table={table} onChange={(t) => q.setData(t)} />
    </div>
  );
}

function PlacesBar({ table }: { table: Table }) {
  return (
    <div>
      <p className={s.placesBig}>
        <strong>
          {table.attendeeCount}/{table.maxAttendees}
        </strong>
        plazas ocupadas
      </p>
      <div className={s.progress}>
        <progress value={table.attendeeCount} max={table.maxAttendees} aria-label="Plazas ocupadas" />
      </div>
    </div>
  );
}

function AttendBox({
  table,
  busy,
  onAttend,
  onCancel,
}: {
  table: Table;
  busy: boolean;
  onAttend: () => void;
  onCancel: () => void;
}) {
  const full = table.attendeeCount >= table.maxAttendees;

  if (table.status === 'finished') {
    return (
      <Card className={s.attendBox}>
        <Alert tone="info">Esta mesa ha terminado. Solo se puede consultar.</Alert>
        <Summary table={table} />
      </Card>
    );
  }

  return (
    <Card className={s.attendBox}>
      <PlacesBar table={table} />
      {table.attending ? (
        <>
          <Alert tone="success">
            <strong>Estás apuntado/a.</strong> Empieza el {formatDateTime(table.startsAt)}. Al empezar, aquí aparecerán
            las herramientas de la mesa.
          </Alert>
          <Button variant="secondary" block onClick={onCancel} loading={busy}>
            Cancelar mi asistencia
          </Button>
        </>
      ) : full ? (
        <>
          <Button size="large" block disabled>
            No quedan plazas
          </Button>
          <p className={ui.muted}>La mesa está completa. Si alguien cancela, se liberará una plaza.</p>
        </>
      ) : (
        <Button size="large" block onClick={onAttend} loading={busy} icon={<CircleCheck size={26} aria-hidden />}>
          ASISTIR A ESTA MESA
        </Button>
      )}
    </Card>
  );
}

/** Botón de cada función de la mesa. Contactos y firmas son las principales (en rojo). */
const TOOLS: Record<FunctionKey, { label: string; icon: LucideIcon; to: string; main: boolean }> = {
  contacts: { label: 'Contacto', icon: UserPlus, to: 'persona', main: true },
  signatures: { label: 'Firma', icon: PenLine, to: 'firma', main: true },
  sales: { label: 'Venta', icon: ShoppingCart, to: 'venta', main: false },
  propaganda: { label: 'Propaganda', icon: Megaphone, to: 'propaganda', main: false },
};

/**
 * Pantalla de trabajo: solo los botones de las funciones activadas en la mesa.
 * Cada tarjeta se puede plegar (y se recuerda): quien solo quiere los botones, cierra el resto.
 */
function WorkMode({ table }: { table: Table }) {
  const flags = useQuery(() => toolsApi.flags(), []);
  const signaturesOff = flags.data ? !flags.data.signatures_enabled : false;
  const tools = table.functions.filter((f) => f.key in TOOLS);
  return (
    <section className={ui.stack} aria-labelledby="work-title">
      <p className={s.workHeader} id="work-title">
        <CircleCheck size={22} aria-hidden /> Estás en esta mesa
      </p>
      <Collapsible id="table.tools" title="Herramientas" icon={<LayoutGrid size={22} aria-hidden />}>
        {tools.length ? (
          <div className={s.toolGrid}>
            {tools.map((f) => {
              const { label, icon: Icon, to, main } = TOOLS[f.key];
              const off = f.key === 'signatures' && signaturesOff;
              const detail = f.campaign && <span className={s.toolDetail}>{f.campaign.name}</span>;
              return off ? (
                <span key={f.key} className={`${s.tool} ${s.toolOff}`} aria-disabled="true">
                  <Icon size={36} aria-hidden />
                  {label}
                  <span className={s.soon}>Desactivada</span>
                </span>
              ) : (
                <Link key={f.key} to={`/mesas/${table.id}/${to}`} className={`${s.tool} ${main ? s.toolMain : s.toolSecondary}`}>
                  <Icon size={36} aria-hidden />
                  {label}
                  {detail}
                </Link>
              );
            })}
          </div>
        ) : (
          <p className={ui.muted}>Esta mesa no tiene funciones activadas. Quien la organiza puede activarlas en «Editar».</p>
        )}
      </Collapsible>
      <Collapsible id="table.summary" title="Resumen de la mesa" icon={<ChartColumn size={22} aria-hidden />}>
        <Summary table={table} />
      </Collapsible>
    </section>
  );
}

/** Resumen siempre agregado: sin datos personales (prompt maestro §4.5). */
export function Summary({ table }: { table: Table }) {
  const { summary: m } = table;
  // Solo las cifras de las funciones activas (o que tengan datos de antes).
  const has = (k: FunctionKey, n: number) => n > 0 || table.functions.some((f) => f.key === k);
  const stats = [
    { value: table.attendeeCount, label: table.attendeeCount === 1 ? 'participante' : 'participantes', show: true },
    { value: m.people, label: m.people === 1 ? 'contacto' : 'contactos', show: has('contacts', m.people) },
    { value: m.signatures, label: m.signatures === 1 ? 'firma' : 'firmas', show: has('signatures', m.signatures) },
    { value: m.sales, label: `${m.sales === 1 ? 'venta' : 'ventas'} · ${m.units} ud.`, show: has('sales', m.sales) },
    { value: formatEuros(m.revenueCents), label: 'ingresos', show: has('sales', m.sales) },
    { value: m.material, label: 'material repartido', show: has('propaganda', m.material) },
    { value: formatDuration(table.startsAt, table.endsAt), label: 'duración', show: true },
  ].filter((st) => st.show);
  return (
    <div className={s.summary}>
      {stats.map((st) => (
        <div key={st.label} className={s.stat}>
          <strong>{st.value}</strong>
          <span>{st.label}</span>
        </div>
      ))}
    </div>
  );
}

function TableFacts({ table }: { table: Table }) {
  return (
    <Collapsible id="table.facts" title="Datos de la mesa" icon={<Info size={22} aria-hidden />}>
      <div className={s.facts}>
      {(table.image || table.lat !== null) && (
        <PlaceImage
          lat={table.lat}
          lng={table.lng}
          photo={table.image}
          alt={table.address || table.name}
          size="large"
          href={table.mapsUrl}
        />
      )}
      <span className={s.meta}>
        <Clock size={20} aria-hidden /> {formatRange(table.startsAt, table.endsAt)}
      </span>
      {(table.zone || table.address) && (
        <span className={s.meta}>
          <MapPin size={20} aria-hidden />
          <span>
            {table.zone && <strong>{table.zone}</strong>}
            {table.zone && table.address && <br />}
            {table.address}
          </span>
        </span>
      )}
      <span className={s.meta}>
        <User size={20} aria-hidden /> Organiza: {table.organizer.displayName}
      </span>
      <span className={s.meta}>
        <Users size={20} aria-hidden /> {table.attendeeCount}/{table.maxAttendees} plazas
      </span>
      <span className={s.meta}>
        <ListChecks size={20} aria-hidden />
        <span>
          {table.functions.length
            ? table.functions.map((f) => (f.campaign ? `${f.name} (${f.campaign.name})` : f.name)).join(' · ')
            : 'Sin funciones activadas'}
        </span>
      </span>
      {table.description && <p className={s.description}>{table.description}</p>}
      {table.mapsUrl && (
        <a className={s.mapsLink} href={table.mapsUrl} target="_blank" rel="noreferrer">
          <ExternalLink size={20} aria-hidden /> Abrir en Google Maps
          <span className="visually-hidden">(se abre en otra pestaña)</span>
        </a>
      )}
      </div>
    </Collapsible>
  );
}

const STATUS_OPTIONS: { value: TableStatus | ''; label: string }[] = [
  { value: '', label: 'Automático (según las fechas)' },
  { value: 'upcoming', label: 'Próxima' },
  { value: 'active', label: 'Activa' },
  { value: 'finished', label: 'Finalizada' },
];

function ManageSection({ table, onChange }: { table: Table; onChange: (t: Table) => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [dialog, setDialog] = useState<'finish' | 'delete' | 'status' | null>(null);
  const [forced, setForced] = useState<TableStatus | ''>(table.statusForced ? table.status : '');
  const [busy, setBusy] = useState(false);
  const { can } = table;

  if (!can.edit && !can.finish && !can.delete && !can.viewAttendees && !can.forceStatus) return null;

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      setDialog(null);
    } catch (err) {
      toast({ tone: 'error', message: err instanceof ApiError ? err.message : 'Algo ha fallado.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Collapsible id="table.manage" title="Gestión de la mesa" icon={<Settings2 size={22} aria-hidden />}>
      <div className={ui.stack}>
      <div className={s.adminActions}>
        {can.viewAttendees && (
          <ButtonLink to={`/mesas/${table.id}/asistentes`} variant="secondary" icon={<Users size={20} aria-hidden />}>
            Ver asistentes
          </ButtonLink>
        )}
        {can.edit && (
          <ButtonLink to={`/mesas/${table.id}/editar`} variant="secondary" icon={<Pencil size={20} aria-hidden />}>
            Editar
          </ButtonLink>
        )}
        {can.finish && (
          <Button variant="secondary" icon={<Flag size={20} aria-hidden />} onClick={() => setDialog('finish')}>
            Finalizar ahora
          </Button>
        )}
        {can.forceStatus && (
          <Button variant="secondary" icon={<Hourglass size={20} aria-hidden />} onClick={() => setDialog('status')}>
            Cambiar estado
          </Button>
        )}
        {can.delete && (
          <Button variant="danger" icon={<Trash2 size={20} aria-hidden />} onClick={() => setDialog('delete')}>
            Borrar
          </Button>
        )}
      </div>
      {table.statusForced && (
        <Alert tone="warning">Un administrador ha fijado el estado de esta mesa a mano.</Alert>
      )}

      <ConfirmDialog
        open={dialog === 'finish'}
        title="¿Finalizar la mesa ahora?"
        confirmLabel="Sí, finalizar"
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() =>
          act(async () => {
            onChange(await tablesApi.finish(table.id));
            toast({ message: 'Mesa finalizada.' });
          })
        }
      >
        <p>Después ya no se podrá asistir ni registrar actividad.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'delete'}
        title="¿Borrar esta mesa?"
        confirmLabel="Sí, borrar"
        danger
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() =>
          act(async () => {
            await tablesApi.remove(table.id);
            toast({ message: 'Mesa borrada.' });
            navigate('/mesas', { replace: true });
          })
        }
      >
        <p>Se borrará también su lista de asistentes. No se puede deshacer.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'status'}
        title="Cambiar el estado"
        confirmLabel="Guardar"
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() =>
          act(async () => {
            onChange(await tablesApi.forceStatus(table.id, forced || null));
            toast({ message: 'Estado actualizado.' });
          })
        }
      >
        <p>Normalmente el estado se calcula solo con las fechas. Este cambio queda registrado.</p>
        <label className={ui.stack}>
          <span>
            <strong>Estado</strong>
          </span>
          <select
            className={ui.input}
            value={forced}
            onChange={(e) => setForced(e.target.value as TableStatus | '')}
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </ConfirmDialog>
      </div>
    </Collapsible>
  );
}
