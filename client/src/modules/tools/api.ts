import { api } from '../../lib/api';

export interface PersonMatch {
  id: string;
  name: string;
  /** Pista enmascarada: «tel. ···45 · Centro» */
  hint: string;
}

export interface FormField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'checkbox';
  required: boolean;
}

export interface Campaign {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'closed';
  formSchema: FormField[];
  /** Objetivo de firmas (null = sin objetivo). */
  goal: number | null;
  signatureCount: number;
  /** Fechas opcionales «2026-11-26». */
  startsOn: string | null;
  endsOn: string | null;
  /** Activa y dentro de sus fechas: se pueden recoger firmas. */
  current: boolean;
  coverUrl: string | null;
}

export type ProductCategory = 'publications' | 'souvenirs' | 'electoral_packs';
export interface Product {
  id: string;
  name: string;
  category: ProductCategory;
  subcategory: string;
  description: string;
  priceCents: number;
  active: boolean;
}

export const CATEGORY_LABEL: Record<ProductCategory, string> = {
  publications: 'Publicaciones',
  souvenirs: 'Souvenirs',
  electoral_packs: 'Packs electorales',
};

export type MaterialType = 'stickers' | 'flyers' | 'posters' | 'informative' | 'other';
export const MATERIAL_LABEL: Record<MaterialType, string> = {
  flyers: 'Folletos',
  stickers: 'Pegatinas',
  posters: 'Carteles',
  informative: 'Informativo',
  other: 'Otros',
};

export interface NewPerson {
  name: string;
  phone?: string;
  email?: string;
  location?: string;
  consent: boolean;
  confirmNew?: boolean;
}

export interface Flags {
  signatures_enabled: boolean;
  affiliation_enabled: boolean;
}

/** Herramientas de la mesa: único punto que habla con el servidor. */
export const toolsApi = {
  flags: () => api.get<{ flags: Flags }>('/settings/flags').then((r) => r.flags),

  searchPeople: (tableId: string, q: string) =>
    api
      .get<{ people: PersonMatch[] }>(`/people/search?tableId=${tableId}&q=${encodeURIComponent(q)}`)
      .then((r) => r.people),
  addPerson: (tableId: string, body: { personId: string } | NewPerson) =>
    api.post<{ person: { id: string; name: string }; recordId: string | null; alreadyRegistered: boolean }>(
      `/tables/${tableId}/people`,
      body,
    ),
  undoPerson: (recordId: string) => api.del(`/table-people/${recordId}`),

  /** Campañas en curso (herramienta «Firma»). */
  currentCampaigns: () => api.get<{ campaigns: Campaign[] }>('/campaigns?current=1').then((r) => r.campaigns),
  /** En curso y próximas (inicio). */
  campaigns: () => api.get<{ campaigns: Campaign[] }>('/campaigns').then((r) => r.campaigns),
  addSignature: (
    tableId: string,
    body: { campaignId: string; personId: string | null; method: 'physical' | 'digital'; data: Record<string, unknown> },
  ) => api.post<{ id: string }>(`/tables/${tableId}/signatures`, body),
  undoSignature: (id: string) => api.del(`/signatures/${id}`),

  products: () => api.get<{ products: Product[] }>('/products').then((r) => r.products),
  addSale: (tableId: string, body: { items: { productId: string; quantity: number }[]; totalCents: number | null }) =>
    api.post<{ id: string }>(`/tables/${tableId}/sales`, body),
  undoSale: (id: string) => api.del(`/sales/${id}`),

  addPropaganda: (tableId: string, body: { materialType: MaterialType; quantity: number }) =>
    api.post<{ id: string }>(`/tables/${tableId}/propaganda`, body),
  undoPropaganda: (id: string) => api.del(`/propaganda/${id}`),
};
