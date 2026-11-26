import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

/** Error con mensaje apto para mostrar al usuario (en español, sin detalles internos). */
export class HttpError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  /** Datos extra para el cliente (p. ej. candidatos a duplicado). Nunca datos internos. */
  details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, fields?: Record<string, string>, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.details = details;
  }
}

export const badRequest = (message: string, fields?: Record<string, string>) =>
  new HttpError(400, 'bad_request', message, fields);
export const unauthorized = (message = 'Tienes que iniciar sesión.') => new HttpError(401, 'unauthorized', message);
export const forbidden = (message = 'No tienes permiso para hacer esto.') => new HttpError(403, 'forbidden', message);
export const notFound = (message = 'No lo hemos encontrado.') => new HttpError(404, 'not_found', message);
export const conflict = (code: string, message: string) => new HttpError(409, code, message);

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of err.issues) {
      const key = issue.path.join('.') || '_';
      fields[key] ??= issue.message;
    }
    res.status(400).json({ error: { code: 'validation', message: 'Revisa los campos marcados.', fields } });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, fields: err.fields, ...err.details } });
    return;
  }
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
    res.status(400).json({ error: { code: 'bad_request', message: 'Petición no válida.' } });
    return;
  }
  // Error inesperado: se registra en el servidor, al usuario solo un mensaje genérico.
  console.error(err);
  res.status(500).json({ error: { code: 'internal', message: 'Algo ha fallado. Inténtalo de nuevo en unos minutos.' } });
};
