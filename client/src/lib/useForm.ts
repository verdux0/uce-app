import { useState, type FormEvent } from 'react';
import { ApiError } from './api';

/**
 * Estado mínimo de un formulario que se envía a la API: valores, envío en curso,
 * error general y errores por campo devueltos por el servidor (que es quien valida).
 */
export function useForm<T extends Record<string, unknown>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const set = <K extends keyof T>(key: K, value: T[K]) => setValues((v) => ({ ...v, [key]: value }));

  /** Props para un <TextField>: valor, onChange y error del campo. */
  const field = (key: keyof T & string) => ({
    name: key,
    value: String(values[key] ?? ''),
    onChange: (e: { target: { value: string } }) => set(key, e.target.value as T[typeof key]),
    error: error?.fields[key],
  });

  const submit = (fn: (v: T) => Promise<void>) => async (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await fn(values);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'unknown', 'Algo ha fallado. Inténtalo de nuevo.'));
    } finally {
      setSubmitting(false);
    }
  };

  return { values, set, setValues, field, submit, submitting, error, setError };
}
