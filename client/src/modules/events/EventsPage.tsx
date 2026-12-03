import { CalendarDays, Flag, Megaphone, PenLine, Plus, Presentation, School, Users, type LucideIcon } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { ButtonLink, EmptyState, LoadError, Loading, PageHeader, ToggleChip } from '../../components/ui';
import { usePersistentState } from '../../lib/usePersistentState';
import { useQuery } from '../../lib/useQuery';
import { tablesApi } from '../tables/api';
import { TableCard } from '../tables/TableBits';
import { toolsApi } from '../tools/api';
import { CampaignCard } from '../tools/CampaignCard';
import { eventsApi } from './api';
import { EventCard, Group } from './EventBits';
import s from './events.module.css';

const ICONS: Record<string, LucideIcon> = {
  tables: Flag,
  signatures: PenLine,
  assembly: Users,
  talk: Presentation,
  mobilization: Megaphone,
  training: School,
};

/**
 * Eventos: la misma estructura que el inicio, pero arriba están todas las categorías
 * (Mesas, Firmas, Asambleas, Charlas…) como interruptores. Activado = rojo; desactivado = blanco.
 * Solo se muestran las categorías activadas. La elección se recuerda en este dispositivo.
 */
export function EventsPage() {
  const { can } = useAuth();
  const seeTables = can('tables.view');
  const categories = useQuery(() => eventsApi.categories(), []);
  const events = useQuery(() => eventsApi.list(), []);
  const tables = useQuery(() => (seeTables ? tablesApi.list('current') : Promise.resolve(null)), [seeTables]);
  // Si las firmas están desactivadas, la categoría «Firmas» no aparece.
  const campaigns = useQuery(() => toolsApi.campaigns().catch(() => null), []);
  // Se guardan las categorías APAGADAS: así una categoría nueva aparece encendida.
  const [hidden, setHidden] = usePersistentState<string[]>('uce.events.hidden', []);

  const all = [
    ...(seeTables ? [{ key: 'tables', name: 'Mesas' }] : []),
    ...(campaigns.data ? [{ key: 'signatures', name: 'Firmas' }] : []),
    ...(categories.data ?? []),
  ];
  const on = (key: string) => !hidden.includes(key);
  const setOn = (key: string, value: boolean) =>
    setHidden((h) => (value ? h.filter((k) => k !== key) : [...new Set([...h, key])]));

  const loading = (categories.loading && !categories.data) || (events.loading && !events.data);
  const error = categories.error ?? events.error;

  return (
    <div className={s.page}>
      <PageHeader
        title="Eventos"
        actions={
          (can('events.create') || can('events.edit')) && (
            <ButtonLink to="/eventos/nuevo" icon={<Plus size={20} aria-hidden />}>
              Nuevo evento
            </ButtonLink>
          )
        }
      />

      <div className={s.chipsBar}>
        <fieldset className={s.chips}>
          <legend className="visually-hidden">Categorías que se muestran</legend>
          {all.map((c) => {
            const Icon = ICONS[c.key] ?? CalendarDays;
            return (
              <ToggleChip key={c.key} pressed={on(c.key)} onChange={(v) => setOn(c.key, v)} icon={<Icon size={18} aria-hidden />}>
                {c.name}
              </ToggleChip>
            );
          })}
        </fieldset>
        <div className={s.chipsActions}>
          <button type="button" className={s.linkButton} onClick={() => setHidden([])}>
            Mostrar todas
          </button>
          <button type="button" className={s.linkButton} onClick={() => setHidden(all.map((c) => c.key))}>
            Ocultar todas
          </button>
        </div>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <LoadError message={error.message} onRetry={() => (categories.reload(), events.reload())} />
      ) : all.every((c) => !on(c.key)) ? (
        <EmptyState icon={<CalendarDays size={40} aria-hidden />} title="No hay ninguna categoría activada.">
          <p>Toca una categoría de arriba para ver sus eventos.</p>
        </EmptyState>
      ) : (
        <>
          {seeTables && on('tables') && (
            <Group
              id="cat-tables"
              title="Mesas"
              items={tables.data ?? []}
              render={(t) => <TableCard table={t} />}
              empty={tables.loading ? <Loading /> : 'No hay mesas activas ni próximas.'}
            />
          )}
          {campaigns.data && on('signatures') && (
            <Group
              id="cat-signatures"
              title="Firmas"
              items={campaigns.data.filter((c) => c.status === 'active')}
              render={(c) => <CampaignCard campaign={c} to={can('signatures.manage') ? `/admin/campanas/${c.id}` : undefined} />}
              empty="No hay campañas de firmas en curso ni próximas."
            />
          )}
          {(categories.data ?? [])
            .filter((c) => on(c.key))
            .map((c) => (
              <Group
                key={c.key}
                id={`cat-${c.key}`}
                title={c.name}
                items={(events.data ?? []).filter((e) => e.category === c.key)}
                render={(e) => <EventCard event={e} />}
                empty={`Nada programado en «${c.name}».`}
              />
            ))}
        </>
      )}
    </div>
  );
}
