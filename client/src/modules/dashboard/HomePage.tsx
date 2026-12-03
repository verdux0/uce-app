import { CalendarPlus, Plus } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { ButtonLink, LoadError, Loading, PageHeader } from '../../components/ui';
import { useQuery } from '../../lib/useQuery';
import { tablesApi } from '../tables/api';
import { TableCard } from '../tables/TableBits';
import { toolsApi } from '../tools/api';
import { CampaignCard } from '../tools/CampaignCard';
import { eventsApi } from '../events/api';
import { EventCard, Group } from '../events/EventBits';
import s from '../events/events.module.css';
import h from './home.module.css';

/**
 * Inicio: mesas activas y próximas (solo con «ver mesas»), campañas de firmas y próximos eventos.
 * Sin saturar de estadísticas. Los accesos rápidos son solo para crear (ver ya está en la navegación).
 */
export function HomePage() {
  const { user, can } = useAuth();
  const seeTables = can('tables.view');
  const q = useQuery(() => (seeTables ? tablesApi.list('current') : Promise.resolve([])), [seeTables]);
  const active = q.data?.filter((t) => t.status === 'active') ?? [];
  const upcoming = q.data?.filter((t) => t.status === 'upcoming').slice(0, 3) ?? [];
  // Campañas de firmas en curso y próximas (también son eventos). Si la función está desactivada, no se muestran.
  const campaigns = useQuery(() => toolsApi.campaigns().catch(() => []), []);
  const nearCampaigns = (campaigns.data ?? []).filter((c) => c.status === 'active').slice(0, 3);
  const events = useQuery(() => eventsApi.list().catch(() => []), []);
  const nextEvents = (events.data ?? []).slice(0, 3);

  const quick = [
    can('tables.create') && (
      <ButtonLink key="table" to="/mesas/nueva" icon={<Plus size={22} aria-hidden />}>
        Nueva mesa
      </ButtonLink>
    ),
    (can('events.create') || can('events.edit')) && (
      <ButtonLink key="event" to="/eventos/nuevo" variant="secondary" icon={<CalendarPlus size={22} aria-hidden />}>
        Nuevo evento
      </ButtonLink>
    ),
  ].filter(Boolean);

  return (
    <div className={s.page}>
      <PageHeader title={`Hola, ${user?.displayName.split(' ')[0] ?? ''}`} />

      {quick.length > 0 && <div className={h.quick}>{quick}</div>}

      {q.loading && !q.data ? (
        <Loading />
      ) : q.error ? (
        <LoadError message={q.error.message} onRetry={q.reload} />
      ) : (
        <>
          {seeTables && (
            <Group
              id="active"
              title="Mesas activas ahora"
              items={active}
              render={(t) => <TableCard table={t} />}
              empty="Ahora mismo no hay ninguna mesa activa."
            />
          )}

          {nearCampaigns.length > 0 && (
            <Group
              id="campaigns"
              title="Campañas de firmas"
              items={nearCampaigns}
              render={(c) => <CampaignCard campaign={c} to={can('signatures.manage') ? `/admin/campanas/${c.id}` : undefined} />}
              empty={null}
            />
          )}

          {seeTables && (
            <Group
              id="upcoming"
              title="Próximas mesas"
              items={upcoming}
              render={(t) => <TableCard table={t} />}
              empty="No hay mesas programadas."
              more={upcoming.length ? { to: '/mesas', label: 'Ver todas' } : undefined}
            />
          )}

          <Group
            id="events"
            title="Próximos eventos"
            items={nextEvents}
            render={(e) => <EventCard event={e} />}
            empty="No hay eventos programados."
            more={{ to: '/eventos', label: 'Ver todos' }}
          />
        </>
      )}
    </div>
  );
}
