import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Clock, MapPin } from 'lucide-react';
import { Badge, Card, ui } from '../../components/ui';
import { formatDay, formatRange, formatTime } from '../../lib/dates';
import type { UceEvent } from './api';
import s from './events.module.css';

/** «Jueves, 3 de diciembre · 19:00 – 21:00» o, sin fin, «Jueves, 3 de diciembre · 19:00». */
export const eventWhen = (e: Pick<UceEvent, 'startsAt' | 'endsAt'>) =>
  e.endsAt ? formatRange(e.startsAt, e.endsAt) : `${formatDay(e.startsAt)} · ${formatTime(e.startsAt)}`;

export function EventCard({ event: e }: { event: UceEvent }) {
  return (
    <Card to={`/eventos/${e.id}`}>
      <div className={s.top}>
        <Badge tone="upcoming">{e.categoryName}</Badge>
      </div>
      <h3 className={s.title}>{e.title}</h3>
      <div className={s.metaList}>
        <span className={s.meta}>
          <Clock size={18} aria-hidden />
          {eventWhen(e)}
        </span>
        {e.place && (
          <span className={s.meta}>
            <MapPin size={18} aria-hidden />
            {e.place}
          </span>
        )}
      </div>
    </Card>
  );
}

/**
 * Grupo de tarjetas con título (inicio y eventos usan la misma estructura).
 * Si no hay elementos, muestra el texto `empty`.
 */
export function Group<T extends { id: string }>({
  id,
  title,
  items,
  render,
  empty,
  more,
}: {
  id: string;
  title: string;
  items: T[];
  render: (item: T) => ReactNode;
  empty: ReactNode;
  more?: { to: string; label: string };
}) {
  return (
    <section className={s.group} aria-labelledby={`${id}-title`}>
      <div className={s.groupHeader}>
        <h2 id={`${id}-title`}>{title}</h2>
        {more && <Link to={more.to}>{more.label}</Link>}
      </div>
      {items.length ? (
        <ul className={ui.list}>
          {items.map((item) => (
            <li key={item.id}>{render(item)}</li>
          ))}
        </ul>
      ) : (
        <div className={ui.muted}>{empty}</div>
      )}
    </section>
  );
}
