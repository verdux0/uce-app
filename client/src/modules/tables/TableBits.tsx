import { CircleCheck, Clock, MapPin, Users } from 'lucide-react';
import { PlaceImage } from '../../components/PlaceImage';
import { Badge, Card } from '../../components/ui';
import { formatRange } from '../../lib/dates';
import { formatEuros } from '../../lib/money';
import type { Table, TableStatus } from './api';
import s from './tables.module.css';

const STATUS: Record<TableStatus, { label: string; tone: 'active' | 'upcoming' | 'finished' }> = {
  active: { label: 'Activa', tone: 'active' },
  upcoming: { label: 'Próxima', tone: 'upcoming' },
  finished: { label: 'Finalizada', tone: 'finished' },
};

/** El estado siempre con texto (nunca solo con color). */
export function StatusBadge({ status }: { status: TableStatus }) {
  const st = STATUS[status];
  return (
    <Badge tone={st.tone}>
      <span className={s.dot} aria-hidden />
      {st.label}
    </Badge>
  );
}

export function Places({ table }: { table: Table }) {
  const full = table.attendeeCount >= table.maxAttendees;
  return (
    <span className={s.meta}>
      <Users size={18} aria-hidden />
      <span>
        <strong>
          {table.attendeeCount}/{table.maxAttendees}
        </strong>{' '}
        {full ? 'plazas · completa' : 'plazas'}
      </span>
    </span>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function TableCard({ table }: { table: Table }) {
  return (
    <Card to={`/mesas/${table.id}`}>
      {(table.image || table.lat !== null) && (
        <div className={s.cardImage}>
          <PlaceImage lat={table.lat} lng={table.lng} photo={table.image} alt={table.address || table.name} />
        </div>
      )}
      <div className={s.cardTop}>
        <StatusBadge status={table.status} />
        {table.attending && (
          <Badge tone="accent" icon={<CircleCheck size={16} aria-hidden />}>
            Asistes
          </Badge>
        )}
      </div>
      <h2 className={s.cardTitle}>{table.name}</h2>
      <div className={s.metaList}>
        <span className={s.meta}>
          <Clock size={18} aria-hidden />
          {formatRange(table.startsAt, table.endsAt)}
        </span>
        {(table.zone || table.address) && (
          <span className={s.meta}>
            <MapPin size={18} aria-hidden />
            {[table.zone, table.address].filter(Boolean).join(' · ')}
          </span>
        )}
        <Places table={table} />
      </div>
      {table.status === 'finished' && (
        <p className={s.cardSummary}>
          {plural(table.summary.people, 'persona', 'personas')} · {plural(table.summary.signatures, 'firma', 'firmas')} ·{' '}
          {plural(table.summary.sales, 'venta', 'ventas')} ({formatEuros(table.summary.revenueCents)}) ·{' '}
          {table.summary.material} de material
        </p>
      )}
    </Card>
  );
}
