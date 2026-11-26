import { Outlet } from 'react-router';
import s from './auth.module.css';

/** Pantallas de acceso: una sola tarjeta centrada, sin distracciones. */
export function AuthLayout() {
  return (
    <main className={s.page}>
      <div className={s.brand}>
        <span className={s.brandMark} aria-hidden>
          UCE
        </span>
        <span className={s.brandName}>UCE App</span>
      </div>
      <div className={s.card}>
        <Outlet />
      </div>
    </main>
  );
}
