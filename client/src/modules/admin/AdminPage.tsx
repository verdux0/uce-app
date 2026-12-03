import { useState } from 'react';
import { Link } from 'react-router';
import {
  ChevronRight,
  Database,
  KeyRound,
  ListChecks,
  PenLine,
  Plus,
  Search,
  Settings,
  ShoppingCart,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { Badge, ButtonLink, Card, EmptyState, LoadError, Loading, PageHeader, TextField, ui } from '../../components/ui';
import { useQuery } from '../../lib/useQuery';
import { adminApi, STATUS_LABEL } from './api';
import s from './admin.module.css';

const SECTIONS: { to: string; label: string; hint: string; icon: LucideIcon; perm: string }[] = [
  { to: '/admin/usuarios', label: 'Usuarios', hint: 'Cuentas, roles y estado', icon: UserCog, perm: 'users.view' },
  { to: '/admin/roles', label: 'Roles y permisos', hint: 'Qué puede hacer cada rol', icon: KeyRound, perm: 'users.view' },
  { to: '/admin/personas', label: 'Personas', hint: 'Fichas y derechos RGPD', icon: Users, perm: 'people.view' },
  { to: '/admin/firmas', label: 'Firmas', hint: 'Registros y revisión', icon: PenLine, perm: 'signatures.view' },
  { to: '/admin/campanas', label: 'Campañas de firmas', hint: 'Formularios de cada campaña', icon: ListChecks, perm: 'signatures.manage' },
  { to: '/admin/catalogo', label: 'Catálogo', hint: 'Productos y precios', icon: ShoppingCart, perm: 'sales.manage' },
  { to: '/admin/ajustes', label: 'Ajustes', hint: 'Activar o desactivar funciones', icon: Settings, perm: 'settings.manage' },
  { to: '/admin/datos', label: 'Consultar datos', hint: 'Buscar y exportar firmas, contactos, ventas…', icon: Database, perm: 'data.explore' },
];

/** Menú de administración: solo aparecen las secciones para las que hay permiso. */
export function AdminPage() {
  const { can } = useAuth();
  return (
    <>
      <PageHeader title="Administración" />
      <Card>
        <ul className={s.menu}>
          {SECTIONS.filter((x) => can(x.perm)).map(({ to, label, hint, icon: Icon }) => (
            <li key={to}>
              <Link to={to} className={s.menuItem}>
                <Icon size={24} aria-hidden />
                <span>
                  <strong>{label}</strong>
                  <br />
                  <span className={ui.muted}>{hint}</span>
                </span>
                <ChevronRight size={22} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

const back = { to: '/admin', label: 'Administración' };

export function UsersPage() {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const users = useQuery(() => adminApi.users(query), [query]);

  return (
    <div className={ui.stack}>
      <PageHeader title="Usuarios" back={back} />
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
      {users.loading && !users.data ? (
        <Loading />
      ) : users.error ? (
        <LoadError message={users.error.message} onRetry={users.reload} />
      ) : users.data?.length ? (
        <ul className={ui.list}>
          {users.data.map((u) => (
            <li key={u.id}>
              <Card to={`/admin/usuarios/${u.id}`}>
                <div className={s.userRow}>
                  <div>
                    <strong>{u.displayName}</strong>
                    <br />
                    <span className={ui.muted}>{u.email}</span>
                  </div>
                  <Badge tone={u.status === 'active' ? 'active' : u.status === 'disabled' ? 'finished' : 'upcoming'}>
                    {STATUS_LABEL[u.status]}
                  </Badge>
                </div>
                <p className={ui.muted}>{u.roles.join(' · ') || 'Sin roles'}</p>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No hay usuarios que coincidan." />
      )}
    </div>
  );
}

export function RolesPage() {
  const { can } = useAuth();
  const roles = useQuery(() => adminApi.roles(), []);
  return (
    <div className={ui.stack}>
      <PageHeader title="Roles y permisos" back={back} />
      <p className={ui.muted}>
        Un rol es un conjunto de permisos. Al cambiar un rol, cambia para todas las personas que lo tienen.
      </p>
      {can('users.manage') && (
        <ButtonLink to="/admin/roles/nuevo" icon={<Plus size={20} aria-hidden />}>
          Nuevo rol
        </ButtonLink>
      )}
      {roles.loading && !roles.data ? (
        <Loading />
      ) : roles.error ? (
        <LoadError message={roles.error.message} onRetry={roles.reload} />
      ) : (
        <ul className={ui.list}>
          {roles.data?.map((r) => (
            <li key={r.id}>
              <Card to={can('users.manage') ? `/admin/roles/${r.id}` : undefined}>
                <div className={s.userRow}>
                  <strong>{r.name}</strong>
                  <span className={ui.muted}>
                    {r.userCount} {r.userCount === 1 ? 'persona' : 'personas'}
                  </span>
                </div>
                {r.description && <p className={ui.muted}>{r.description}</p>}
                <p className={s.perms}>{r.permissionKeys.length} permisos</p>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
