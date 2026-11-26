import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Alert } from '../../components/ui';
import { api } from '../../lib/api';
import { DEMO_ACCOUNTS } from '../../lib/demo/backend';
import s from './auth.module.css';
import t from '../tools/tools.module.css';

/** Entrada de la demo: se elige una cuenta de ejemplo (no hay contraseñas ni datos reales). */
export function DemoLogin({ onDone }: { onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const enter = async (email: string) => {
    setBusy(true);
    await api.post('/auth/login', { email });
    await onDone();
  };
  return (
    <>
      <h1>Demo de UCE App</h1>
      <div className={s.form}>
        <Alert tone="info">
          Versión de demostración con <strong>datos ficticios</strong>. Lo que hagas se guarda solo en este navegador.
        </Alert>
        <p>Elige con qué cuenta quieres entrar:</p>
        <ul className={t.results}>
          {DEMO_ACCOUNTS.map((a) => (
            <li key={a.email}>
              <button type="button" className={t.result} onClick={() => enter(a.email)} disabled={busy}>
                <span>
                  <strong>{a.label}</strong>
                  <br />
                  <span className={s.legal}>{a.hint}</span>
                </span>
                <ChevronRight size={22} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
