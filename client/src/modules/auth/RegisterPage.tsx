import { useState } from 'react';
import { Link } from 'react-router';
import { Alert, Button, Checkbox, TextField } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/useForm';
import { UCE_LINKS } from '../contact/links';
import s from './auth.module.css';

export function RegisterPage() {
  const form = useForm({ displayName: '', email: '', password: '', acceptPrivacy: false });
  const [done, setDone] = useState(false);

  const onSubmit = form.submit(async (v) => {
    await api.post('/auth/register', v);
    setDone(true);
  });

  if (done) {
    return (
      <>
        <h1>Revisa tu correo</h1>
        <div className={s.form}>
          <Alert tone="success">
            Te hemos enviado un enlace a <strong>{form.values.email}</strong>. Ábrelo para activar tu cuenta.
          </Alert>
          <p className={s.legal}>Si no lo ves en unos minutos, mira en la carpeta de spam.</p>
        </div>
        <div className={s.links}>
          <Link to="/entrar">Volver a entrar</Link>
        </div>
      </>
    );
  }

  return (
    <>
      <h1>Crear una cuenta</h1>
      <form className={s.form} onSubmit={onSubmit} noValidate>
        {form.error && Object.keys(form.error.fields).length === 0 && <Alert tone="error">{form.error.message}</Alert>}
        <TextField label="Tu nombre" autoComplete="name" hint="Así te verán en las mesas." {...form.field('displayName')} />
        <TextField label="Correo" type="email" autoComplete="email" inputMode="email" {...form.field('email')} />
        <TextField
          label="Contraseña"
          type="password"
          autoComplete="new-password"
          hint="Al menos 10 caracteres. Una frase fácil de recordar funciona bien."
          {...form.field('password')}
        />
        <div>
          <Checkbox
            label="He leído y acepto la política de privacidad de UCE"
            checked={form.values.acceptPrivacy}
            onChange={(e) => form.set('acceptPrivacy', e.target.checked)}
          />
          {form.error?.fields.acceptPrivacy && <Alert tone="error">{form.error.fields.acceptPrivacy}</Alert>}
          <p className={s.legal}>
            Responsable: Unificación Comunista de España. Finalidad: gestionar tu acceso a UCE App. Base jurídica: tu
            consentimiento. Puedes ejercer tus derechos como explica la{' '}
            <a href={UCE_LINKS.privacy} target="_blank" rel="noreferrer">
              política de privacidad
            </a>
            .
          </p>
        </div>
        <Button type="submit" size="large" block loading={form.submitting}>
          Crear cuenta
        </Button>
      </form>
      <div className={s.links}>
        <Link to="/entrar">Ya tengo cuenta</Link>
      </div>
    </>
  );
}
