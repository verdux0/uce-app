import { api } from '../../lib/api';

export interface EventCategory {
  key: string;
  name: string;
}

export interface UceEvent {
  id: string;
  title: string;
  category: string;
  categoryName: string;
  description: string;
  startsAt: string;
  endsAt: string | null;
  place: string;
  mapsUrl: string | null;
  createdBy: string | null;
  can: { edit: boolean; delete: boolean };
}

export interface EventInput {
  title: string;
  category: string;
  description: string;
  startsAt: string;
  endsAt: string | null;
  place: string;
  mapsUrl: string | null;
}

type One = { event: UceEvent };

/** Único punto del módulo que habla con el servidor. */
export const eventsApi = {
  categories: () => api.get<{ categories: EventCategory[] }>('/events/categories').then((r) => r.categories),
  list: (scope: 'upcoming' | 'past' = 'upcoming') =>
    api.get<{ events: UceEvent[] }>(`/events?scope=${scope}`).then((r) => r.events),
  get: (id: string) => api.get<One>(`/events/${id}`).then((r) => r.event),
  create: (input: EventInput) => api.post<One>('/events', input).then((r) => r.event),
  update: (id: string, input: EventInput) => api.put<One>(`/events/${id}`, input).then((r) => r.event),
  remove: (id: string) => api.del(`/events/${id}`),
};
