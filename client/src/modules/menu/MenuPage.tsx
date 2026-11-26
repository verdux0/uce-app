import { Link } from 'react-router';
import { ChevronRight, CircleUser, LogOut, Mail, Shield, UserCog, type LucideIcon } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { Card, PageHeader } from '../../components/ui';
import { ADMIN_PERMISSIONS } from '../admin/api';
import s from './menu.module.css';

/** Menú del móvil: lo que no cabe en la barra inferior. Admin y Seguridad solo con permiso. */
export function MenuPage() {
  const { can, logout } = useAuth();
  const items: { to: string; label: string; icon: LucideIcon; show: boolean }[] = [
    { to: '/cuenta', label: 'Mi cuenta', icon: CircleUser, show: true },
    { to: '/contacto', label: 'Contáctanos', icon: Mail, show: true },
    { to: '/admin', label: 'Administración', icon: UserCog, show: ADMIN_PERMISSIONS.some(can) },
    { to: '/seguridad', label: 'Seguridad', icon: Shield, show: can('security.view') },
  ];

  return (
    <>
      <PageHeader title="Menú" />
      <Card>
        <ul className={s.list}>
          {items
            .filter((i) => i.show)
            .map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <Link to={to} className={s.item}>
                  <Icon size={24} aria-hidden />
                  <span>{label}</span>
                  <ChevronRight size={22} aria-hidden />
                </Link>
              </li>
            ))}
          <li>
            <button type="button" className={s.item} onClick={logout}>
              <LogOut size={24} aria-hidden />
              <span>Cerrar sesión</span>
            </button>
          </li>
        </ul>
      </Card>
    </>
  );
}
