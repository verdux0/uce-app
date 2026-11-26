import { ButtonLink, EmptyState, PageHeader } from '../components/ui';

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="No encontrado" />
      <EmptyState title="Esta página no existe o no tienes acceso.">
        <ButtonLink to="/" variant="secondary">
          Ir al inicio
        </ButtonLink>
      </EmptyState>
    </>
  );
}
