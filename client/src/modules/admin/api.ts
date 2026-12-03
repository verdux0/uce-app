import { api } from '../../lib/api';
import type { Campaign, FormField, Product, ProductCategory } from '../tools/api';

export interface UserSummary {
  id: string;
  email: string;
  displayName: string;
  status: 'pending' | 'active' | 'disabled';
  roles: string[];
  createdAt: string;
}
export interface UserDetail extends Omit<UserSummary, 'roles'> {
  emailVerifiedAt: string | null;
  roleIds: string[];
  permissionKeys: string[];
}
export interface Role {
  id: string;
  key: string;
  name: string;
  description: string;
  isDefault: boolean;
  permissionKeys: string[];
  userCount: number;
}
export interface Permission {
  key: string;
  description: string;
}

export const STATUS_LABEL = { pending: 'Sin confirmar', active: 'Activa', disabled: 'Desactivada' } as const;

export const adminApi = {
  users: (q: string) => api.get<{ users: UserSummary[] }>(`/users?q=${encodeURIComponent(q)}`).then((r) => r.users),
  user: (id: string) => api.get<{ user: UserDetail }>(`/users/${id}`).then((r) => r.user),
  setStatus: (id: string, status: 'active' | 'disabled') => api.patch(`/users/${id}/status`, { status }),
  setRoles: (id: string, roleIds: string[]) => api.put(`/users/${id}/roles`, { roleIds }),
  setPermissions: (id: string, permissionKeys: string[]) => api.put(`/users/${id}/permissions`, { permissionKeys }),
  roles: () => api.get<{ roles: Role[] }>('/roles').then((r) => r.roles),
  permissions: () => api.get<{ permissions: Permission[] }>('/roles/permissions').then((r) => r.permissions),
  createRole: (body: { name: string; description: string; permissionKeys: string[] }) =>
    api.post<{ id: string }>('/roles', body),
  updateRole: (id: string, body: { name: string; description: string; permissionKeys: string[] }) =>
    api.put(`/roles/${id}`, body),
  deleteRole: (id: string) => api.del(`/roles/${id}`),
};

// ---------- Fase 3 ----------

export interface PersonFull {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  location: string | null;
  consentPurpose: string;
  consentAt: string;
  createdAt: string;
}
export interface SignatureRow {
  id: string;
  campaignName: string;
  tableId: string | null;
  tableName: string | null;
  /** Quién la registró. */
  createdByName: string | null;
  date: string;
  method: 'physical' | 'digital';
  reviewStatus: 'pending' | 'valid' | 'rejected';
  hasPerson: boolean;
  createdAt: string;
}
export interface SignatureDetail extends Omit<SignatureRow, 'hasPerson' | 'createdAt' | 'tableId' | 'createdByName'> {
  personName: string | null;
  formSchema: FormField[];
  data: Record<string, string | number | boolean>;
}
export const REVIEW_LABEL = { pending: 'Pendiente', valid: 'Válida', rejected: 'Rechazada' } as const;
export const METHOD_LABEL = { physical: 'En papel', digital: 'Digital' } as const;

export interface ProductInput {
  name: string;
  category: ProductCategory;
  subcategory: string;
  description: string;
  priceCents: number;
  active: boolean;
}
export interface CampaignInput {
  name: string;
  description: string;
  status: 'active' | 'closed';
  startsOn: string | null;
  endsOn: string | null;
  goal: number | null;
  formSchema: FormField[];
}

export const phase3Api = {
  people: (q: string) => api.get<{ people: PersonFull[] }>(`/people?q=${encodeURIComponent(q)}`).then((r) => r.people),
  person: (id: string) =>
    api.get<{ person: PersonFull; tables: { id: string; name: string; registeredAt: string }[] }>(`/people/${id}`),
  exportPerson: (id: string) => api.get<unknown>(`/people/${id}/export`),
  updatePerson: (id: string, body: { name: string; phone: string; email: string; location: string }) =>
    api.patch(`/people/${id}`, body),
  deletePerson: (id: string) => api.del(`/people/${id}`),

  signatures: (campaignId: string) =>
    api.get<{ signatures: SignatureRow[]; total: number }>(`/signatures${campaignId ? `?campaignId=${campaignId}` : ''}`),
  signature: (id: string) => api.get<{ signature: SignatureDetail }>(`/signatures/${id}`).then((r) => r.signature),
  review: (id: string, status: SignatureRow['reviewStatus']) => api.patch(`/signatures/${id}/review`, { status }),

  campaigns: () => api.get<{ campaigns: Campaign[] }>('/campaigns').then((r) => r.campaigns),
  createCampaign: (b: CampaignInput) => api.post<{ campaign: Campaign }>('/campaigns', b).then((r) => r.campaign),
  updateCampaign: (id: string, b: CampaignInput) => api.put<{ campaign: Campaign }>(`/campaigns/${id}`, b).then((r) => r.campaign),
  uploadCover: (id: string, image: Blob) => api.putBinary<{ campaign: Campaign }>(`/campaigns/${id}/cover`, image),
  deleteCover: (id: string) => api.del(`/campaigns/${id}/cover`),

  products: () => api.get<{ products: Product[] }>('/products?all=1').then((r) => r.products),
  createProduct: (b: ProductInput) => api.post('/products', b),
  updateProduct: (id: string, b: ProductInput) => api.put(`/products/${id}`, b),

  setFlag: (key: string, enabled: boolean) => api.put(`/settings/flags/${key}`, { enabled }),
};

// ---------- Panel de datos ----------

export type ExploreEntity = 'signatures' | 'contacts' | 'sales' | 'tables' | 'campaigns' | 'events';
export type ExploreFilter = 'campaignId' | 'tableId' | 'userId';
export interface ExploreOptions {
  entities: { key: ExploreEntity; filters: ExploreFilter[] }[];
  campaigns: { id: string; name: string }[];
  tables: { id: string; name: string; startsAt: string }[];
  users: { id: string; name: string }[];
}
export interface ExploreQuery {
  q?: string;
  from?: string;
  to?: string;
  campaignId?: string;
  tableId?: string;
  userId?: string;
  page?: number;
}
export interface ExploreResult {
  entity: ExploreEntity;
  columns: { key: string; label: string; type: 'text' | 'datetime' | 'date' | 'number' | 'money' }[];
  rows: Record<string, string | number | null>[];
  total: number;
  page: number;
  pageSize: number;
}

const qs = (o: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== '') as [string, string][]).toString();

export const exploreApi = {
  options: () => api.get<ExploreOptions>('/explore/options'),
  query: (entity: ExploreEntity, f: ExploreQuery) => api.get<ExploreResult>(`/explore/${entity}?${qs({ ...f })}`),
  /** Todo (hasta 5000 filas) para el CSV. Queda registrado. */
  exportAll: (entity: ExploreEntity, f: ExploreQuery) =>
    api.get<ExploreResult>(`/explore/${entity}?${qs({ ...f, page: undefined, export: '1' })}`),
};

/** Permisos que dan acceso a alguna sección de Administración. */
export const ADMIN_PERMISSIONS = [
  'users.view',
  'people.view',
  'signatures.view',
  'signatures.manage',
  'sales.manage',
  'settings.manage',
  'data.explore',
];
