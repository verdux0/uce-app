import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Alert, Button, TextField } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/useForm';
import s from './auth.module.css';

export function ForgotPasswordPage() {
  const form = useForm({ email: '' });
  const [sent, setSent] = useState(false);
  const onSubmit = form.submit(async (v) => {
    await api.post('/auth/forgot-password', v);
    setSent(true);
  });

  return (
    <>
      <h1>Recuperar la contraseña</h1>
      {sent ? (
        <div className={s.form}>
          <Alert tone="success">
            Si hay una cuenta con ese correo, te hemos enviado un enlace para elegir una contraseña nueva. Caduca en 1
            hora.
          </Alert>
        </div>
      ) : (
        <form className={s.form} onSubmit={onSubmit} noValidate>
          <p>Escribe tu correo y te enviaremos un enlace.</p>
          {form.error && !form.error.fields.email && <Alert tone="error">{form.error.message}</Alert>}
          <TextField label="Correo" type="email" autoComplete="email" inputMode="email" {...form.field('email')} />
          <Button type="submit" size="large" block loading={form.submitting}>
            Enviar enlace
          </Button>
        </form>
      )}
      <div className={s.links}>
        <Link to="/entrar">Volver a entrar</Link>
      </div>
    </>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const form = useForm({ password: '' });
  const [done, setDone] = useState(false);
  const onSubmit = form.submit(async (v) => {
    await api.post('/auth/reset-password', { token: params.get('token') ?? '', password: v.password });
    setDone(true);
  });

  return (
    <>
      <h1>Nueva contraseña</h1>
      {done ? (
        <div className={s.form}>
          <Alert tone="success">Contraseña cambiada. Por seguridad hemos cerrado tus sesiones abiertas.</Alert>
          <Link to="/entrar">Entrar con la nueva contraseña</Link>
        </div>
      ) : (
        <form className={s.form} onSubmit={onSubmit} noValidate>
          {form.error && !form.error.fields.password && (
            <Alert tone="error">
              {form.error.message} <Link to="/recuperar">Pedir otro enlace</Link>
            </Alert>
          )}
          <TextField
            label="Contraseña nueva"
            type="password"
            autoComplete="new-password"
            hint="Al menos 10 caracteres."
            {...form.field('password')}
          />
          <Button type="submit" size="large" block loading={form.submitting}>
            Guardar contraseña
          </Button>
        </form>
      )}
    </>
  );
}
