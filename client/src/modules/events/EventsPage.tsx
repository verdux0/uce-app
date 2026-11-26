import { CalendarDays } from 'lucide-react';
import { EmptyState, PageHeader } from '../../components/ui';

/** Fase 4. La sección existe para que la navegación sea la definitiva desde ya. */
export function EventsPage() {
  return (
    <>
      <PageHeader title="Eventos" />
      <EmptyState icon={<CalendarDays size={40} aria-hidden />} title="Próximamente">
        <p>Aquí verás las charlas, asambleas y otros eventos de UCE.</p>
      </EmptyState>
    </>
  );
}
