import { Flag, Plus } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { ButtonLink, EmptyState, LoadError, Loading, PageHeader, Tabs, ui } from '../../components/ui';
import { useQuery } from '../../lib/useQuery';
import { tablesApi } from './api';
import { TableCard } from './TableBits';

export function TablesPage({ scope }: { scope: 'current' | 'finished' }) {
  const { can } = useAuth();
  const { data, error, loading, reload } = useQuery(() => tablesApi.list(scope), [scope]);
  // Las activas primero, luego las próximas por fecha.
  const tables = scope === 'current' ? data?.slice().sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active')) : data;

  return (
    <>
      <PageHeader
        title="Mesas"
        actions={
          can('tables.create') && (
            <ButtonLink to="/mesas/nueva" icon={<Plus size={20} aria-hidden />}>
              Nueva mesa
            </ButtonLink>
          )
        }
      />
      <Tabs
        items={[
          { to: '/mesas', label: 'Activas y próximas', end: true },
          { to: '/mesas/finalizadas', label: 'Historial' },
        ]}
      />
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <LoadError message={error.message} onRetry={reload} />
      ) : tables?.length ? (
        <ul className={ui.list}>
          {tables.map((t) => (
            <li key={t.id}>
              <TableCard table={t} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<Flag size={40} aria-hidden />}
          title={scope === 'current' ? 'No hay mesas activas ni próximas.' : 'Todavía no hay mesas finalizadas.'}
        />
      )}
    </>
  );
}
