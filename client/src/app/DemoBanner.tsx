import { FlaskConical } from 'lucide-react';
import { useAuth } from './AuthContext';
import { resetDemo } from '../lib/demo/backend';
import s from './Layout.module.css';

/** Aviso permanente en la demo: nadie debe confundirla con la app real ni meter datos reales. */
export function DemoBanner() {
  const { logout } = useAuth();
  return (
    <div className={s.demoBanner} role="note">
      <FlaskConical size={20} aria-hidden />
      <p>
        <strong>Demo con datos ficticios.</strong> No escribas datos reales.
      </p>
      <button
        type="button"
        onClick={() => {
          resetDemo();
          location.reload();
        }}
      >
        Reiniciar
      </button>
      <button type="button" onClick={logout}>
        Cambiar de cuenta
      </button>
    </div>
  );
}
