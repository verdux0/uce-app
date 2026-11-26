import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Download, Pencil, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, Card, ConfirmDialog, EmptyState, LoadError, Loading, PageHeader, TextField, ui } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { formatDateTime } from '../../lib/dates';
import { useForm } from '../../lib/useForm';
import { useQuery } from '../../lib/useQuery';
import { phase3Api } from './api';
import s from './admin.module.css';

export function PeoplePage() {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const people = useQuery(() => phase3Api.people(query), [query]);

  return (
    <div className={ui.stack}>
      <PageHeader title="Personas" back={{ to: '/admin', label: 'Administración' }} />
      <Alert tone="info">Cada consulta de esta sección queda registrada.</Alert>
      <form
        className={s.search}
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(q);
        }}
      >
        <TextField label="Buscar por nombre o correo" optional value={q} onChange={(e) => setQ(e.target.value)} type="search" />
        <button type="submit" className={s.searchButton} aria-label="Buscar">
          <Search size={22} aria-hidden />
        </button>
      </form>
      {people.loading && !people.data ? (
        <Loading />
      ) : people.error ? (
        <LoadError message={people.error.message} onRetry={people.reload} />
      ) : people.data?.length ? (
        <ul className={ui.list}>
          {people.data.map((p) => (
            <li key={p.id}>
              <Card to={`/admin/personas/${p.id}`}>
                <strong>{p.name}</strong>
                <p className={ui.muted}>{[p.location, `alta ${formatDateTime(p.createdAt)}`].filter(Boolean).join(' · ')}</p>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No hay personas que coincidan." />
      )}
    </div>
  );
}

/** Ficha de persona con los derechos RGPD: acceso (exportar), rectificación y supresión. */
export function PersonDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const q = useQuery(() => phase3Api.person(id), [id]);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm({ name: '', phone: '', email: '', location: '' });
  const back = { to: '/admin/personas', label: 'Personas' };

  if (q.loading && !q.data) return <Loading />;
  if (q.error || !q.data) {
    return (
      <>
        <PageHeader title="Persona" back={back} />
        <LoadError message={q.error?.message ?? 'No se ha podido cargar.'} onRetry={q.reload} />
      </>
    );
  }
  const { person: p, tables } = q.data;
  const manage = can('people.manage');

  const startEdit = () => {
    form.setValues({ name: p.name, phone: p.phone ?? '', email: p.email ?? '', location: p.location ?? '' });
    setEditing(true);
  };
  const save = form.submit(async (v) => {
    await phase3Api.updatePerson(id, v);
    setEditing(false);
    toast({ message: 'Datos corregidos.' });
    q.reload();
  });
  const exportData = async () => {
    const data = await phase3Api.exportPerson(id);
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `persona-${id.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ message: 'Datos exportados.' });
  };
  const remove = async () => {
    try {
      await phase3Api.deletePerson(id);
      toast({ message: 'Ficha borrada.' });
      navigate('/admin/personas', { replace: true });
    } catch (e) {
      toast({ tone: 'error', message: e instanceof ApiError ? e.message : 'Algo ha fallado.' });
    }
  };

  return (
    <div className={ui.stack}>
      <PageHeader title={p.name} back={back} />
      {editing ? (
        <Card>
          <form className={ui.stack} onSubmit={save} noValidate>
            <h2>Corregir datos</h2>
            <TextField label="Nombre" {...form.field('name')} />
            <TextField label="Teléfono" optional type="tel" {...form.field('phone')} />
            <TextField label="Correo" optional type="email" {...form.field('email')} />
            <TextField label="Localidad o barrio" optional {...form.field('location')} />
            <Button type="submit" loading={form.submitting}>
              Guardar
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancelar
            </Button>
          </form>
        </Card>
      ) : (
        <Card>
          <dl className={s.dataList}>
            <dt>Teléfono</dt>
            <dd>{p.phone || '—'}</dd>
            <dt>Correo</dt>
            <dd>{p.email || '—'}</dd>
            <dt>Localidad</dt>
            <dd>{p.location || '—'}</dd>
            <dt>Finalidad</dt>
            <dd>{p.consentPurpose}</dd>
            <dt>Consentimiento</dt>
            <dd>{formatDateTime(p.consentAt)}</dd>
          </dl>
        </Card>
      )}
      <Card>
        <h2>Mesas donde se registró</h2>
        {tables.length ? (
          <ul>
            {tables.map((t) => (
              <li key={t.id}>
                {t.name} · {formatDateTime(t.registeredAt)}
              </li>
            ))}
          </ul>
        ) : (
          <p className={ui.muted}>Ninguna.</p>
        )}
      </Card>
      {manage && !editing && (
        <div className={ui.stack}>
          <Button variant="secondary" icon={<Pencil size={20} aria-hidden />} onClick={startEdit}>
            Corregir datos
          </Button>
          <Button variant="secondary" icon={<Download size={20} aria-hidden />} onClick={exportData}>
            Exportar sus datos (derecho de acceso)
          </Button>
          <Button variant="danger" icon={<Trash2 size={20} aria-hidden />} onClick={() => setConfirmDelete(true)}>
            Borrar ficha (derecho de supresión)
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirmDelete}
        title={`¿Borrar la ficha de ${p.name}?`}
        confirmLabel="Sí, borrar"
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={remove}
      >
        <p>Se borran sus datos de contacto y su paso por las mesas. Sus firmas y compras quedan anónimas. No se puede deshacer.</p>
      </ConfirmDialog>
    </div>
  );
}
