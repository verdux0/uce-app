import { ADMIN_PERMISSIONS } from '../modules/admin/api';
import { BookOpen, CalendarDays, Flag, House, Menu, Shield, UserCog, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Si se indica, el enlace solo aparece con alguno de estos permisos. */
  anyOf?: string[];
  end?: boolean;
}

/** Barra inferior (móvil): 5 iconos fijos. */
export const mobileNav: NavItem[] = [
  { to: '/', label: 'Inicio', icon: House, end: true },
  // Solo militantes o quien tenga el permiso (el servidor lo exige igualmente).
  { to: '/mesas', label: 'Mesas', icon: Flag, anyOf: ['tables.view'] },
  { to: '/eventos', label: 'Eventos', icon: CalendarDays },
  { to: '/biblioteca', label: 'Biblioteca', icon: BookOpen },
  { to: '/menu', label: 'Menú', icon: Menu },
];

/** Menú lateral (escritorio): las mismas secciones + las restringidas si hay permiso. */
export const sideNav: NavItem[] = [
  ...mobileNav.slice(0, 4),
  { to: '/admin', label: 'Administración', icon: UserCog, anyOf: ADMIN_PERMISSIONS },
  { to: '/seguridad', label: 'Seguridad', icon: Shield, anyOf: ['security.view'] },
];
