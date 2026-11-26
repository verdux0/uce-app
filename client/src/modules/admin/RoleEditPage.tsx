import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useToast } from '../../components/Toast';
import { Alert, Button, Card, ConfirmDialog, LoadError, Loading, PageHeader, TextField, ui } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { useForm } from '../../lib/useForm';
import { useQuery } from '../../lib/useQuery';
import { adminApi } from './api';
import { PermissionChecklist } from './PermissionChecklist';

export function RoleEditPage() {
  const { id = 'nuevo' } = useParams();
  const isNew = id === 'nuevo';
  const navigate = useNavigate();
  const toast = useToast();
  const q = useQuery(() => Promise.all([adminApi.roles(), adminApi.permissions()]), []);
  const form = useForm({ name: '', description: '' });
  const [keys, setKeys] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const role = q.data?.[0].find((r) => r.id === id);

  useEffect(() => {
    if (!role) return;
    form.setValues({ name: role.name, description: role.description });
    setKeys(role.permissionKeys);
  }, [role?.id]);

  const back = { to: '/admin/roles', label: 'Roles' };
  if (q.loading && !q.data) return <Loading />;
  if (q.error || !q.data) return <LoadError message={q.error?.message ?? 'No se ha podido cargar.'} onRetry={q.reload} />;
  if (!isNew && !role) return <LoadError message="Este rol no existe." />;

  const onSubmit = form.submit(async (v) => {
    const body = { ...v, permissionKeys: keys };
    if (isNew) await adminApi.createRole(body);
    else await adminApi.updateRole(id, body);
    toast({ message: isNew ? 'Rol creado.' : 'Rol guardado.' });
    navigate('/admin/roles');
  });

  const remove = async () => {
    try {
      await adminApi.deleteRole(id);
      toast({ message: 'Rol borrado.' });
      navigate('/admin/roles');
    } catch (err) {
      setConfirmDelete(false);
      toast({ tone: 'error', message: err instanceof ApiError ? err.message : 'Algo ha fallado.' });
    }
  };

  return (
    <div className={ui.stack}>
      <PageHeader title={isNew ? 'Nuevo rol' : `Rol: ${role!.name}`} back={back} />
      {role && (
        <p className={ui.muted}>
          Lo tienen {role.userCount} {role.userCount === 1 ? 'persona' : 'personas'}. Los cambios se aplican a todas.
        </p>
      )}
      <Card>
        <form className={ui.stack} onSubmit={onSubmit} noValidate>
          {form.error && !Object.keys(form.error.fields).length && <Alert tone="error">{form.error.message}</Alert>}
          <TextField label="Nombre" {...form.field('name')} />
          <TextField label="Descripción" optional {...form.field('description')} />
          <h2>Permisos</h2>
          <PermissionChecklist permissions={q.data[1]} selected={keys} onChange={setKeys} />
          <Button type="submit" size="large" block loading={form.submitting}>
            {isNew ? 'Crear rol' : 'Guardar rol'}
          </Button>
        </form>
      </Card>
      {role && !role.isDefault && (
        <Button variant="danger" onClick={() => setConfirmDelete(true)}>
          Borrar rol
        </Button>
      )}
      <ConfirmDialog
        open={confirmDelete}
        title="¿Borrar este rol?"
        confirmLabel="Sí, borrar"
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={remove}
      >
        <p>Solo se puede borrar si nadie lo tiene asignado.</p>
      </ConfirmDialog>
    </div>
  );
}
