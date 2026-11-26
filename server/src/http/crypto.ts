import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { signaturesKey } from '../config.ts';

/** Cifra un objeto con AES-256-GCM (confidencialidad + integridad). */
export function encryptJson(value: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', signaturesKey, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { iv, authTag: cipher.getAuthTag(), ciphertext };
}

export function decryptJson<T = unknown>(enc: { iv: Buffer; authTag: Buffer; ciphertext: Buffer }): T {
  const decipher = createDecipheriv('aes-256-gcm', signaturesKey, enc.iv);
  decipher.setAuthTag(enc.authTag);
  return JSON.parse(Buffer.concat([decipher.update(enc.ciphertext), decipher.final()]).toString('utf8'));
}

/** Token aleatorio para cookies y enlaces de correo (se entrega al usuario). */
export const newToken = () => randomBytes(32).toString('base64url');

/** Lo que se guarda en la base de datos: nunca el token en claro. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest();

/** Hash para agrupar intentos por correo sin guardar el correo en el registro de seguridad. */
export const hashIdentifier = (value: string) =>
  createHash('sha256').update(value.trim().toLowerCase()).digest('hex').slice(0, 32);
