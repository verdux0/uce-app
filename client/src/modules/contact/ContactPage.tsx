import type { ReactNode } from 'react';
import { ExternalLink, Mail, MapPin, Shield } from 'lucide-react';
import { Card, PageHeader, ui } from '../../components/ui';
import { UCE_LINKS, UCE_SOCIAL } from './links';
import s from './contact.module.css';

function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={s.link}>
      <span>{children}</span>
      <ExternalLink size={20} aria-hidden />
      <span className="visually-hidden">(se abre en otra pestaña)</span>
    </a>
  );
}

/** Canales oficiales de UCE. Se enlazan a uce.es para no duplicar datos que cambian. */
export function ContactPage() {
  return (
    <div className={ui.stack}>
      <PageHeader title="Contáctanos" subtitle="Canales oficiales de Unificación Comunista de España." />

      <Card>
        <h2 className={s.title}>
          <Mail size={22} aria-hidden /> Escríbenos
        </h2>
        <ExtLink href={UCE_LINKS.contact}>Formulario de contacto en uce.es</ExtLink>
      </Card>

      <Card>
        <h2 className={s.title}>
          <MapPin size={22} aria-hidden /> Sedes y teléfonos
        </h2>
        <ExtLink href={UCE_LINKS.contact}>Encuéntranos en tu provincia</ExtLink>
      </Card>

      <Card>
        <h2 className={s.title}>Redes sociales</h2>
        <ul className={s.links}>
          {UCE_SOCIAL.map((n) => (
            <li key={n.url}>
              <ExtLink href={n.url}>
                <strong>{n.label}</strong> · {n.handle}
              </ExtLink>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2 className={s.title}>
          <Shield size={22} aria-hidden /> Privacidad
        </h2>
        <ul className={s.links}>
          <li>
            <ExtLink href={UCE_LINKS.privacy}>Política de privacidad</ExtLink>
          </li>
          <li>
            <ExtLink href={UCE_LINKS.legal}>Aviso legal</ExtLink>
          </li>
        </ul>
      </Card>
    </div>
  );
}
