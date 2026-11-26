import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api';

/**
 * Carga datos de la API para una pantalla. Deliberadamente simple (sin caché global):
 * si algún día hace falta, se sustituye por TanStack Query y se documenta en docs/decisiones.md.
 */
export function useQuery<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<ApiError | undefined>();
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await loadRef.current());
      setError(undefined);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'unknown', 'Algo ha fallado.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => void reload(), deps);

  return { data, setData, error, loading, reload };
}
