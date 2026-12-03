import { api } from '../../lib/api';

export type DocumentCategory = 'publications' | 'posters' | 'templates' | 'graphics' | 'training' | 'other';

export const DOCUMENT_CATEGORY_LABEL: Record<DocumentCategory, string> = {
  publications: 'Publicaciones',
  posters: 'Carteles',
  templates: 'Modelos de documentos',
  graphics: 'Material gráfico',
  training: 'Formación',
  other: 'Otros',
};

export interface LibraryDocument {
  id: string;
  title: string;
  description: string;
  category: DocumentCategory;
  url: string | null;
  file: { name: string; contentType: string; size: number; url: string } | null;
  updatedAt: string;
}

export interface DocumentInput {
  title: string;
  description: string;
  category: DocumentCategory;
  url: string | null;
}

export const MAX_FILE_BYTES = 10_000_000;
export const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

type One = { document: LibraryDocument };

/** Único punto del módulo que habla con el servidor. */
export const libraryApi = {
  list: () => api.get<{ documents: LibraryDocument[] }>('/documents').then((r) => r.documents),
  get: (id: string) => api.get<One>(`/documents/${id}`).then((r) => r.document),
  create: (b: DocumentInput) => api.post<One>('/documents', b).then((r) => r.document),
  update: (id: string, b: DocumentInput) => api.put<One>(`/documents/${id}`, b).then((r) => r.document),
  remove: (id: string) => api.del(`/documents/${id}`),
  uploadFile: (id: string, file: Blob, name: string) =>
    api.putBinary<One>(`/documents/${id}/file?name=${encodeURIComponent(name)}`, file).then((r) => r.document),
  deleteFile: (id: string) => api.del<One>(`/documents/${id}/file`).then((r) => r.document),
};

/** 1234567 → «1,2 MB» */
export function formatSize(bytes: number) {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
}
