import { BookOpen } from 'lucide-react';
import { EmptyState, PageHeader } from '../../components/ui';

/** Fase 4. La sección existe para que la navegación sea la definitiva desde ya. */
export function LibraryPage() {
  return (
    <>
      <PageHeader title="Biblioteca" />
      <EmptyState icon={<BookOpen size={40} aria-hidden />} title="Próximamente">
        <p>Aquí encontrarás publicaciones, carteles, modelos de documentos y material gráfico.</p>
      </EmptyState>
    </>
  );
}
