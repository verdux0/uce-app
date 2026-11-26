import { CalendarDays, Flag, Plus } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { ButtonLink, EmptyState, LoadError, Loading, PageHeader, ui } from '../../components/ui';
import { useQuery } from '../../lib/useQuery';
import { tablesApi } from '../tables/api';
import { TableCard } from '../tables/TableBits';
import { toolsApi } from '../tools/api';
import { CampaignCard } from '../tools/CampaignCard';
import s from './home.module.css';

/** Inicio: mesas activas y próximas, y accesos rápidos. Sin saturar de estadísticas. */
export function HomePage() {
  const { user, can } = useAuth();
  const q = useQuery(() => tablesApi.list('current'), []);
  const active = q.data?.filter((t) => t.status === 'active') ?? [];
  const upcoming = q.data?.filter((t) => t.status === 'upcoming').slice(0, 3) ?? [];
  // Campañas de firmas en curso y próximas (también son eventos). Si la función está desactivada, no se muestran.
  const campaigns = useQuery(() => toolsApi.campaigns().catch(() => []), []);
  const nearCampaigns = (campaigns.data ?? []).filter((c) => c.status === 'active').slice(0, 3);

  return (
    <div className={s.page}>
      <PageHeader title={`Hola, ${user?.displayName.split(' ')[0] ?? ''}`} />

      <div className={s.quick}>
        <ButtonLink to="/mesas" variant="secondary" icon={<Flag size={22} aria-hidden />}>
          Ver mesas
        </ButtonLink>
        {can('tables.create') && (
          <ButtonLink to="/mesas/nueva" icon={<Plus size={22} aria-hidden />}>
            Nueva mesa
          </ButtonLink>
        )}
      </div>

      {q.loading && !q.data ? (
        <Loading />
      ) : q.error ? (
        <LoadError message={q.error.message} onRetry={q.reload} />
      ) : (
        <>
          <section className={ui.stack} aria-labelledby="active-title">
            <h2 id="active-title">Mesas activas ahora</h2>
            {active.length ? (
              <ul className={ui.list}>
                {active.map((t) => (
                  <li key={t.id}>
                    <TableCard table={t} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className={ui.muted}>Ahora mismo no hay ninguna mesa activa.</p>
            )}
          </section>

          {nearCampaigns.length > 0 && (
            <section className={ui.stack} aria-labelledby="campaigns-title">
              <h2 id="campaigns-title">Campañas de firmas</h2>
              <ul className={ui.list}>
                {nearCampaigns.map((c) => (
                  <li key={c.id}>
                    <CampaignCard campaign={c} to={can('signatures.manage') ? `/admin/campanas/${c.id}` : undefined} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className={ui.stack} aria-labelledby="upcoming-title">
            <h2 id="upcoming-title">Próximas mesas</h2>
            {upcoming.length ? (
              <ul className={ui.list}>
                {upcoming.map((t) => (
                  <li key={t.id}>
                    <TableCard table={t} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={<CalendarDays size={36} aria-hidden />} title="No hay mesas programadas." />
            )}
          </section>
        </>
      )}
    </div>
  );
}
