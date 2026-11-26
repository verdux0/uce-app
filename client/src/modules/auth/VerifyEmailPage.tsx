import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Alert, Loading } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import s from './auth.module.css';

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const [state, setState] = useState<'loading' | 'ok' | string>('loading');
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return; // el enlace es de un solo uso: no reenviar en StrictMode
    sent.current = true;
    api
      .post('/auth/verify-email', { token: params.get('token') ?? '' })
      .then(() => setState('ok'))
      .catch((e) => setState(e instanceof ApiError ? e.message : 'No hemos podido confirmar el correo.'));
  }, [params]);

  return (
    <>
      <h1>Confirmar correo</h1>
      <div className={s.form}>
        {state === 'loading' && <Loading label="Confirmando…" />}
        {state === 'ok' && <Alert tone="success">¡Listo! Tu cuenta está activa.</Alert>}
        {state !== 'loading' && state !== 'ok' && <Alert tone="error">{state}</Alert>}
      </div>
      <div className={s.links}>
        <Link to="/entrar">Entrar</Link>
      </div>
    </>
  );
}
