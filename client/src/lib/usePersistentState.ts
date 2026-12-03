import { useEffect, useState } from 'react';

/**
 * Estado que se recuerda en este dispositivo (localStorage): tarjetas plegadas, filtros…
 * Solo preferencias de interfaz, nunca datos personales.
 */
export function usePersistentState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* modo privado o sin espacio: no se recuerda, pero funciona */
    }
  }, [key, value]);
  return [value, setValue] as const;
}
