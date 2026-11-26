import { lazy, Suspense, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../../app/AuthContext';
import { Alert, Button, TextField } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/useForm';
import s from './auth.module.css';

// Solo se carga en la compilación de demo (ver Layout.tsx).
const DemoLogin = __DEMO__ ? lazy(() => import('./DemoLogin').then((m) => ({ default: m.DemoLogin }))) : null;

export function LoginPage() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  const form = useForm({ email: '', password: '' });
  const [resent, setResent] = useState(false);

  const onSubmit = form.submit(async (v) => {
    await api.post('/auth/login', v);
    await refresh();
    navigate(from, { replace: true });
  });

  if (DemoLogin) {
    return (
      <Suspense fallback={null}>
        <DemoLogin
          onDone={async () => {
            await refresh();
            navigate(from, { replace: true });
          }}
        />
      </Suspense>
    );
  }

  const resend = async () => {
    await api.post('/auth/resend-verification', { email: form.values.email }).catch(() => {});
    setResent(true);
  };

  return (
    <>
      <h1>Entrar</h1>
      <form className={s.form} onSubmit={onSubmit} noValidate>
        {form.error && !form.error.fields.email && !form.error.fields.password && (
          <Alert tone="error">
            <p>{form.error.message}</p>
            {form.error.code === 'email_not_verified' &&
              (resent ? (
                <p>Te hemos enviado otro correo. Revisa también la carpeta de spam.</p>
              ) : (
                <Button variant="ghost" onClick={resend}>
                  Enviarme el correo otra vez
                </Button>
              ))}
          </Alert>
        )}
        <TextField label="Correo" type="email" autoComplete="email" inputMode="email" {...form.field('email')} />
        <TextField label="Contraseña" type="password" autoComplete="current-password" {...form.field('password')} />
        <Button type="submit" size="large" block loading={form.submitting}>
          Entrar
        </Button>
      </form>
      <div className={s.links}>
        <Link to="/recuperar">¿Has olvidado la contraseña?</Link>
        <Link to="/registro">Crear una cuenta</Link>
      </div>
    </>
  );
}
