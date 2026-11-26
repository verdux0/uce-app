/** Error de la API con mensaje para el usuario y, si los hay, errores por campo. */
export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;
  /** Datos extra que envía el servidor con el error (p. ej. candidatos a duplicado). */
  details: Record<string, unknown>;
  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}, details: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.details = details;
  }
}

/** Compilación de demostración para GitHub Pages: sin servidor, datos ficticios en el navegador. */
export const IS_DEMO = __DEMO__;

async function request<T>(method: string, path: string, body?: unknown, contentType = 'application/json'): Promise<T> {
  if (__DEMO__) {
    // Import dinámico: en la compilación normal esta rama se elimina y la demo no se incluye.
    const { demoRequest } = await import('./demo/backend');
    return demoRequest<T>(method, path, body instanceof Blob ? await blobToDataUrl(body) : body);
  }
  let res: Response;
  try {
    res = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: {
        'content-type': contentType,
        // Cabecera anti-CSRF que el servidor exige en las peticiones que cambian datos.
        'x-requested-with': 'uce-app',
      },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'No hay conexión. Comprueba tu internet y vuelve a intentarlo.');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const e = json?.error;
    throw new ApiError(res.status, e?.code ?? 'unknown', e?.message ?? 'Algo ha fallado. Inténtalo de nuevo.', e?.fields, e ?? {});
  }
  return json as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown = {}) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown = {}) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
  /** Sube un fichero binario (p. ej. una imagen ya reducida). */
  putBinary: <T>(path: string, blob: Blob) => request<T>('PUT', path, blob, blob.type),
};

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}
