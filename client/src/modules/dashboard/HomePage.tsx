import { CalendarDays, Flag, Plus } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { ButtonLink, EmptyState, LoadError, Loading, PageHeader, ui } from '../../components/ui';
import { useQuery } from '../../lib/useQuery';
import { tablesApi } from '../tables/api';
import { TableCard } from '../tables/TableBits';
import s from './home.module.css';

/** Inicio: mesas activas y próximas, y accesos rápidos. Sin saturar de estadísticas. */
export function HomePage() {
  const { user, can } = useAuth();
  const q = useQuery(() => tablesApi.list('current'), []);
  const active = q.data?.filter((t) => t.status === 'active') ?? [];
  const upcoming = q.data?.filter((t) => t.status === 'upcoming').slice(0, 3) ?? [];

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
