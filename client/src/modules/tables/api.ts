import { api } from '../../lib/api';

export type TableStatus = 'upcoming' | 'active' | 'finished';

export interface Table {
  id: string;
  name: string;
  organizer: { id: string; displayName: string };
  description: string;
  zone: string;
  address: string;
  lat: number | null;
  lng: number | null;
  /** Enlace de Google Maps guardado o generado a partir de las coordenadas. */
  mapsUrl: string | null;
  wikidata: string | null;
  /** Foto de referencia del lugar (Wikimedia Commons), si la hay. */
  image: { url: string; creditUrl: string } | null;
  startsAt: string;
  endsAt: string;
  maxAttendees: number;
  attendeeCount: number;
  status: TableStatus;
  statusForced: boolean;
  attending: boolean;
  createdAt: string;
  /** Funciones activas: la mesa solo muestra estos botones. */
  functions: TableFunction[];
  /** Siempre agregado: sin datos personales. */
  summary: { people: number; signatures: number; sales: number; units: number; revenueCents: number; material: number };
  can: { edit: boolean; finish: boolean; delete: boolean; forceStatus: boolean; viewAttendees: boolean };
}

/** Claves conocidas por la app. El catálogo del servidor puede crecer (las desconocidas se ignoran). */
export type FunctionKey = 'signatures' | 'contacts' | 'sales' | 'propaganda';

export interface TableFunction {
  key: FunctionKey;
  name: string;
  /** Solo en «Recoger firmas»: campaña asociada (obligatoria). */
  campaign: { id: string; name: string } | null;
}

export interface FunctionType {
  key: FunctionKey;
  name: string;
  description: string;
  requiresCampaign: boolean;
}

export interface TableInput {
  name: string;
  description: string;
  zone: string;
  address: string;
  lat: number | null;
  lng: number | null;
  mapsUrl: string | null;
  wikidata: string | null;
  startsAt: string;
  endsAt: string;
  maxAttendees: number;
  functions: { key: FunctionKey; campaignId: string | null }[];
}

export interface Attendee {
  userId: string;
  displayName: string;
  attendedAt: string;
}

type One = { table: Table };

/** Único punto del módulo que habla con el servidor. */
export const tablesApi = {
  list: (scope: 'current' | 'finished') => api.get<{ tables: Table[] }>(`/tables?scope=${scope}`).then((r) => r.tables),
  get: (id: string) => api.get<One>(`/tables/${id}`).then((r) => r.table),
  create: (input: TableInput) => api.post<One>('/tables', input).then((r) => r.table),
  update: (id: string, input: TableInput) => api.put<One>(`/tables/${id}`, input).then((r) => r.table),
  remove: (id: string) => api.del(`/tables/${id}`),
  finish: (id: string) => api.post<One>(`/tables/${id}/finish`).then((r) => r.table),
  forceStatus: (id: string, status: TableStatus | null) =>
    api.put<One>(`/tables/${id}/status`, { status }).then((r) => r.table),
  attend: (id: string) => api.post<One>(`/tables/${id}/attend`).then((r) => r.table),
  cancel: (id: string) => api.del<One>(`/tables/${id}/attend`).then((r) => r.table),
  functionTypes: () => api.get<{ functions: FunctionType[] }>('/tables/functions').then((r) => r.functions),
  attendees: (id: string) => api.get<{ attendees: Attendee[] }>(`/tables/${id}/attendees`).then((r) => r.attendees),
};
