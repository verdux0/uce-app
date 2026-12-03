import { CalendarDays, PenLine } from 'lucide-react';
import { Badge, Card } from '../../components/ui';
import type { Campaign } from './api';
import s from './campaign.module.css';

const dayFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' });
/** «2026-11-30» → «30 de noviembre» (a mediodía para que la zona horaria no cambie el día). */
export const formatDay = (iso: string) => dayFmt.format(new Date(`${iso}T12:00:00`));

export function campaignWhen(c: Pick<Campaign, 'startsOn' | 'endsOn' | 'current' | 'status'>) {
  if (c.status === 'closed') return 'Cerrada';
  if (c.current) return c.endsOn ? `En curso · hasta el ${formatDay(c.endsOn)}` : 'En curso';
  if (c.startsOn) return `Empieza el ${formatDay(c.startsOn)}${c.endsOn ? ` · hasta el ${formatDay(c.endsOn)}` : ''}`;
  return 'Terminada';
}

const num = new Intl.NumberFormat('es-ES');

/** «123 de 500 firmas» con barra de progreso. */
export function GoalProgress({ count, goal }: { count: number; goal: number }) {
  return (
    <div className={s.goal}>
      <span>
        <strong>{num.format(count)}</strong> de {num.format(goal)} firmas ({Math.min(100, Math.round((count / goal) * 100))} %)
      </span>
      <progress value={Math.min(count, goal)} max={goal} aria-label="Firmas recogidas sobre el objetivo" />
    </div>
  );
}

/** Tarjeta de campaña de firmas (inicio y administración). La portada es opcional. */
export function CampaignCard({ campaign: c, to }: { campaign: Campaign; to?: string }) {
  return (
    <Card to={to}>
      {c.coverUrl ? (
        <img src={c.coverUrl} alt="" className={s.cover} loading="lazy" />
      ) : (
        <div className={s.placeholder} aria-hidden>
          <PenLine size={36} />
        </div>
      )}
      <div className={s.top}>
        <Badge tone={c.current ? 'active' : c.status === 'closed' ? 'finished' : 'upcoming'}>
          <span className={s.dot} aria-hidden />
          {c.current ? 'En curso' : c.status === 'closed' ? 'Cerrada' : 'Próximamente'}
        </Badge>
        <span className={s.kind}>Campaña de firmas</span>
      </div>
      <h3 className={s.title}>{c.name}</h3>
      <p className={s.meta}>
        <CalendarDays size={18} aria-hidden /> {campaignWhen(c)}
      </p>
      {c.goal !== null && <GoalProgress count={c.signatureCount} goal={c.goal} />}
      {c.description && <p className={s.description}>{c.description}</p>}
    </Card>
  );
}
