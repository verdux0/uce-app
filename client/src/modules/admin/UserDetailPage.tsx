import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, LoadError, Loading, PageHeader, ui } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { formatDateTime } from '../../lib/dates';
import { useQuery } from '../../lib/useQuery';
import { adminApi, STATUS_LABEL } from './api';
import { PermissionChecklist } from './PermissionChecklist';

export function UserDetailPage() {
  const { id = '' } = useParams();
  const { user: me, can } = useAuth();
  const toast = useToast();
  const q = useQuery(() => Promise.all([adminApi.user(id), adminApi.roles(), adminApi.permissions()]), [id]);
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [permKeys, setPermKeys] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDisable, setConfirmDisable] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    setRoleIds(q.data[0].roleIds);
    setPermKeys(q.data[0].permissionKeys);
  }, [q.data]);

  const back = { to: '/admin/usuarios', label: 'Usuarios' };
  if (q.loading && !q.data) return <Loading />;
  if (q.error || !q.data) {
    return (
      <>
        <PageHeader title="Usuario" back={back} />
        <LoadError message={q.error?.message ?? 'No se ha podido cargar.'} onRetry={q.reload} />
      </>
    );
  }
  const [user, roles, permissions] = q.data;
  const isMe = user.id === me?.id;
  const editable = can('users.manage') && !isMe;

  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast({ message: ok });
      setConfirmDisable(false);
      q.reload();
    } catch (err) {
      toast({ tone: 'error', message: err instanceof ApiError ? err.message : 'Algo ha fallado.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={ui.stack}>
      <PageHeader
        title={user.displayName}
        back={back}
        subtitle={
          <>
            {user.email} · <Badge tone={user.status === 'active' ? 'active' : 'finished'}>{STATUS_LABEL[user.status]}</Badge>
          </>
        }
      />
      <p className={ui.muted}>Cuenta creada el {formatDateTime(user.createdAt)}.</p>
      {isMe && <Alert tone="info">Es tu propia cuenta: otro administrador debe hacer los cambios.</Alert>}

      <Card>
        <fieldset className={ui.stack} disabled={!editable}>
          <legend>
            <h2>Roles</h2>
          </legend>
          {roles.map((r) => (
            <Checkbox
              key={r.id}
              label={r.name}
              hint={r.description}
              checked={roleIds.includes(r.id)}
              onChange={(e) => setRoleIds(e.target.checked ? [...roleIds, r.id] : roleIds.filter((x) => x !== r.id))}
            />
          ))}
          {editable && (
            <Button
              variant="secondary"
              loading={busy === 'roles'}
              onClick={() => act('roles', () => adminApi.setRoles(user.id, roleIds), 'Roles guardados.')}
            >
              Guardar roles
            </Button>
          )}
        </fieldset>
      </Card>

      <Card>
        <div className={ui.stack}>
          <h2>Permisos sueltos</h2>
          <p className={ui.muted}>Además de los de sus roles. Úsalos solo para casos concretos.</p>
          <PermissionChecklist permissions={permissions} selected={permKeys} onChange={setPermKeys} disabled={!editable} />
          {editable && (
            <Button
              variant="secondary"
              loading={busy === 'perms'}
              onClick={() => act('perms', () => adminApi.setPermissions(user.id, permKeys), 'Permisos guardados.')}
            >
              Guardar permisos
            </Button>
          )}
        </div>
      </Card>

      {editable && user.status !== 'pending' && (
        <Card>
          <div className={ui.stack}>
            <h2>Estado de la cuenta</h2>
            {user.status === 'active' ? (
              <Button variant="danger" onClick={() => setConfirmDisable(true)}>
                Desactivar cuenta
              </Button>
            ) : (
              <Button
                variant="secondary"
                loading={busy === 'status'}
                onClick={() => act('status', () => adminApi.setStatus(user.id, 'active'), 'Cuenta reactivada.')}
              >
                Reactivar cuenta
              </Button>
            )}
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={confirmDisable}
        title={`¿Desactivar la cuenta de ${user.displayName}?`}
        confirmLabel="Sí, desactivar"
        danger
        loading={busy === 'status'}
        onCancel={() => setConfirmDisable(false)}
        onConfirm={() => act('status', () => adminApi.setStatus(user.id, 'disabled'), 'Cuenta desactivada.')}
      >
        <p>Se cerrarán todas sus sesiones y no podrá entrar hasta que se reactive. Sus datos no se borran.</p>
      </ConfirmDialog>
    </div>
  );
}
