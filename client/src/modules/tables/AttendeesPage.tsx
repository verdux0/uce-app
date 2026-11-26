import { useParams } from 'react-router';
import { Users } from 'lucide-react';
import { Card, EmptyState, LoadError, Loading, PageHeader } from '../../components/ui';
import { formatDateTime } from '../../lib/dates';
import { useQuery } from '../../lib/useQuery';
import { tablesApi } from './api';
import s from './tables.module.css';

/** Lista de asistentes: requiere el permiso tables.attendees.view (D-008). */
export function AttendeesPage() {
  const { id = '' } = useParams();
  const q = useQuery(() => Promise.all([tablesApi.get(id), tablesApi.attendees(id)]), [id]);
  const back = { to: `/mesas/${id}`, label: 'Volver a la mesa' };

  if (q.loading && !q.data) return <Loading />;
  if (q.error || !q.data) {
    return (
      <>
        <PageHeader title="Asistentes" back={back} />
        <LoadError message={q.error?.message ?? 'No se ha podido cargar.'} onRetry={q.reload} />
      </>
    );
  }
  const [table, attendees] = q.data;

  return (
    <>
      <PageHeader title="Asistentes" back={back} subtitle={`${table.name} · ${attendees.length}/${table.maxAttendees} plazas`} />
      <Card>
        {attendees.length === 0 ? (
          <EmptyState icon={<Users size={40} aria-hidden />} title="Todavía no se ha apuntado nadie." />
        ) : (
          <ol>
            {attendees.map((a) => (
              <li key={a.userId} className={s.attendeeRow}>
                <strong>{a.displayName}</strong>
                <span>{formatDateTime(a.attendedAt)}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </>
  );
}
