import { lazy, Suspense } from 'react';
import { NavLink, Outlet } from 'react-router';
import { CircleUser, LogOut, Mail } from 'lucide-react';
import { useAuth } from './AuthContext';
import { mobileNav, sideNav, type NavItem } from './nav';
import s from './Layout.module.css';

// Solo se carga en la compilación de demo: así el simulador no entra en la versión real.
const DemoBanner = __DEMO__ ? lazy(() => import('./DemoBanner').then((m) => ({ default: m.DemoBanner }))) : null;

function NavEntry({ item, className, activeClass }: { item: NavItem; className: string; activeClass: string }) {
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.end} className={({ isActive }) => `${className} ${isActive ? activeClass : ''}`}>
      <Icon size={24} aria-hidden />
      <span>{item.label}</span>
    </NavLink>
  );
}

/** Estructura de la app con sesión: menú lateral en escritorio, barra inferior en móvil. */
export function Layout() {
  const { user, can, logout } = useAuth();
  const visible = (i: NavItem) => !i.anyOf || i.anyOf.some(can);

  return (
    <div className={s.shell}>
      <a href="#contenido" className={s.skip}>
        Saltar al contenido
      </a>

      <aside className={s.sidebar} aria-label="Menú principal">
        <div className={s.brand}>
          <span className={s.brandMark} aria-hidden>
            UCE
          </span>
          <span>UCE App</span>
        </div>
        <nav className={s.sideNav}>
          {sideNav.filter(visible).map((item) => (
            <NavEntry key={item.to} item={item} className={s.sideLink} activeClass={s.sideLinkActive} />
          ))}
        </nav>
        <div className={s.sideFooter}>
          <NavEntry
            item={{ to: '/cuenta', label: user?.displayName ?? 'Mi cuenta', icon: CircleUser }}
            className={s.sideLink}
            activeClass={s.sideLinkActive}
          />
          <NavEntry item={{ to: '/contacto', label: 'Contáctanos', icon: Mail }} className={s.sideLink} activeClass={s.sideLinkActive} />
          <button type="button" className={s.sideLink} onClick={logout}>
            <LogOut size={24} aria-hidden />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      <main id="contenido" className={s.main} tabIndex={-1}>
        <div className={s.content}>
          {DemoBanner && (
            <Suspense fallback={null}>
              <DemoBanner />
            </Suspense>
          )}
          <Outlet />
        </div>
      </main>

      <nav className={s.bottomNav} aria-label="Menú principal">
        {mobileNav.filter(visible).map((item) => (
          <NavEntry key={item.to} item={item} className={s.bottomLink} activeClass={s.bottomLinkActive} />
        ))}
      </nav>
    </div>
  );
}
