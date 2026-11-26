import nodemailer from 'nodemailer';
import { config } from '../../config.ts';

const transport = config.smtp.host
  ? nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.port === 465,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    })
  : null;

/** Últimos correos "enviados" sin SMTP (solo desarrollo y pruebas). */
export const devOutbox: { to: string; subject: string; text: string }[] = [];

export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  if (transport) {
    await transport.sendMail({ from: config.smtp.from, to, subject, text });
    return;
  }
  devOutbox.push({ to, subject, text });
  if (devOutbox.length > 50) devOutbox.shift();
  if (!config.isTest) console.log(`\n[correo de desarrollo] Para: ${to}\nAsunto: ${subject}\n${text}\n`);
}
