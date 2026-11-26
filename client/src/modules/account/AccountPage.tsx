import { LogOut, Monitor } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, Card, Loading, PageHeader, TextField, ui } from '../../components/ui';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/dates';
import { useForm } from '../../lib/useForm';
import { useQuery } from '../../lib/useQuery';

interface SessionInfo {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  device: string;
  current: boolean;
}

export function AccountPage() {
  const { user, refresh, logout } = useAuth();
  const toast = useToast();

  const nameForm = useForm({ displayName: user?.displayName ?? '' });
  const saveName = nameForm.submit(async (v) => {
    await api.patch('/account', v);
    await refresh();
    toast({ message: 'Nombre guardado.' });
  });

  const pwForm = useForm({ currentPassword: '', newPassword: '' });
  const savePassword = pwForm.submit(async (v) => {
    await api.post('/account/password', v);
    pwForm.setValues({ currentPassword: '', newPassword: '' });
    sessions.reload();
    toast({ message: 'Contraseña cambiada. Hemos cerrado tus otras sesiones.' });
  });

  const sessions = useQuery(() => api.get<{ sessions: SessionInfo[] }>('/account/sessions').then((r) => r.sessions), []);
  const revoke = async (id: string) => {
    await api.del(`/account/sessions/${id}`);
    sessions.reload();
    toast({ message: 'Sesión cerrada.' });
  };
  const revokeOthers = async () => {
    await api.post('/account/sessions/revoke-others');
    sessions.reload();
    toast({ message: 'Hemos cerrado tus otras sesiones.' });
  };
  const others = sessions.data?.filter((x) => !x.current) ?? [];

  return (
    <div className={ui.stack}>
      <PageHeader title="Mi cuenta" subtitle={user?.email} />

      <Card>
        <form className={ui.stack} onSubmit={saveName} noValidate>
          <h2>Tu nombre</h2>
          <TextField label="Nombre" autoComplete="name" {...nameForm.field('displayName')} />
          <Button type="submit" variant="secondary" loading={nameForm.submitting}>
            Guardar nombre
          </Button>
        </form>
      </Card>

      <Card>
        <form className={ui.stack} onSubmit={savePassword} noValidate>
          <h2>Cambiar contraseña</h2>
          {pwForm.error && !Object.keys(pwForm.error.fields).length && <Alert tone="error">{pwForm.error.message}</Alert>}
          <TextField label="Contraseña actual" type="password" autoComplete="current-password" {...pwForm.field('currentPassword')} />
          <TextField
            label="Contraseña nueva"
            type="password"
            autoComplete="new-password"
            hint="Al menos 10 caracteres."
            {...pwForm.field('newPassword')}
          />
          <Button type="submit" variant="secondary" loading={pwForm.submitting}>
            Cambiar contraseña
          </Button>
        </form>
      </Card>

      <Card>
        <div className={ui.stack}>
          <h2>Dónde has iniciado sesión</h2>
          {sessions.loading && !sessions.data ? (
            <Loading />
          ) : (
            <ul className={ui.list}>
              {sessions.data?.map((x) => (
                <li key={x.id} className={ui.row}>
                  <Monitor size={22} aria-hidden />
                  <span>
                    <strong>{x.device}</strong> {x.current && '(este dispositivo)'}
                    <br />
                    <span className={ui.muted}>Última actividad: {formatDateTime(x.lastSeenAt)}</span>
                  </span>
                  {!x.current && (
                    <Button variant="ghost" onClick={() => revoke(x.id)}>
                      Cerrar
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {others.length > 0 && (
            <Button variant="secondary" onClick={revokeOthers}>
              Cerrar todas las demás sesiones
            </Button>
          )}
        </div>
      </Card>

      <Button variant="danger" icon={<LogOut size={20} aria-hidden />} onClick={logout}>
        Cerrar sesión
      </Button>
    </div>
  );
}
