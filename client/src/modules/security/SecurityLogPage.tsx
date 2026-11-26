import { useState } from 'react';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { Badge, Button, Card, EmptyState, LoadError, Loading, PageHeader, ui } from '../../components/ui';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/dates';
import { useQuery } from '../../lib/useQuery';
import s from './security.module.css';

interface Entry {
  id: number;
  type: string;
  severity: 'info' | 'warning' | 'critical';
  actor: { id: string; displayName: string } | null;
  targetId: string | null;
  ip: string | null;
  description: string;
  createdAt: string;
}

/** Nombres legibles de los eventos del registro de seguridad. */
const EVENT_LABEL: Record<string, string> = {
  login_success: 'Inicio de sesión',
  login_failed: 'Intento de inicio de sesión fallido',
  login_disabled_account: 'Intento de entrar con cuenta desactivada',
  logout: 'Cierre de sesión',
  rate_limited: 'Bloqueo por demasiados intentos',
  register: 'Registro de cuenta',
  email_verified: 'Correo confirmado',
  verification_resent: 'Reenvío de confirmación',
  password_reset_requested: 'Petición de recuperar contraseña',
  password_reset: 'Contraseña restablecida',
  password_changed: 'Contraseña cambiada',
  password_change_failed: 'Cambio de contraseña fallido',
  session_revoked: 'Sesión cerrada a distancia',
  sessions_revoked_others: 'Cierre de las demás sesiones',
  access_denied: 'Acceso denegado',
  account_disabled: 'Cuenta desactivada',
  account_enabled: 'Cuenta reactivada',
  user_roles_changed: 'Roles de usuario cambiados',
  user_permissions_changed: 'Permisos de usuario cambiados',
  role_created: 'Rol creado',
  role_changed: 'Rol modificado',
  role_deleted: 'Rol borrado',
  role_granted_cli: 'Rol asignado por línea de comandos',
  table_status_forced: 'Estado de mesa forzado',
  table_finished: 'Mesa finalizada',
  table_deleted: 'Mesa borrada',
  table_corrected: 'Mesa finalizada corregida',
};

const SEVERITY = {
  info: { label: 'Info', icon: Info, tone: 'neutral' as const },
  warning: { label: 'Aviso', icon: TriangleAlert, tone: 'accent' as const },
  critical: { label: 'Crítico', icon: CircleAlert, tone: 'finished' as const },
};

export function SecurityLogPage() {
  const [severity, setSeverity] = useState<'' | Entry['severity']>('');
  const [older, setOlder] = useState<Entry[]>([]);
  const q = useQuery(
    () => api.get<{ entries: Entry[] }>(`/security/log${severity ? `?severity=${severity}` : ''}`).then((r) => r.entries),
    [severity],
  );
  const entries = [...(q.data ?? []), ...older];

  const loadMore = async () => {
    const last = entries.at(-1);
    if (!last) return;
    const params = new URLSearchParams({ before: String(last.id), ...(severity ? { severity } : {}) });
    const r = await api.get<{ entries: Entry[] }>(`/security/log?${params}`);
    setOlder((o) => [...o, ...r.entries]);
  };

  return (
    <div className={ui.stack}>
      <PageHeader title="Seguridad" subtitle="Registro de seguridad: qué ha pasado, cuándo y quién." />
      <label className={s.filter}>
        <strong>Mostrar</strong>
        <select
          className={ui.input}
          value={severity}
          onChange={(e) => {
            setOlder([]);
            setSeverity(e.target.value as typeof severity);
          }}
        >
          <option value="">Todo</option>
          <option value="critical">Solo críticos</option>
          <option value="warning">Solo avisos</option>
          <option value="info">Solo informativos</option>
        </select>
      </label>

      {q.loading && !q.data ? (
        <Loading />
      ) : q.error ? (
        <LoadError message={q.error.message} onRetry={q.reload} />
      ) : entries.length === 0 ? (
        <EmptyState title="No hay registros." />
      ) : (
        <Card>
          <ul className={s.log}>
            {entries.map((e) => {
              const sev = SEVERITY[e.severity];
              return (
                <li key={e.id} className={s.entry}>
                  <Badge tone={sev.tone} icon={<sev.icon size={16} aria-hidden />}>
                    {sev.label}
                  </Badge>
                  <div>
                    <strong>{EVENT_LABEL[e.type] ?? e.type}</strong>
                    {e.description && <span className={ui.muted}> · {e.description}</span>}
                    <br />
                    <span className={ui.muted}>
                      {formatDateTime(e.createdAt)}
                      {e.actor && ` · ${e.actor.displayName}`}
                      {e.ip && ` · IP ${e.ip}`}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {(q.data?.length ?? 0) >= 100 && (
        <Button variant="secondary" onClick={loadMore}>
          Cargar más antiguos
        </Button>
      )}
    </div>
  );
}
