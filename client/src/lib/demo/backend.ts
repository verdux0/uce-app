/**
 * MODO DEMO (GitHub Pages): simula la API dentro del navegador con DATOS FICTICIOS.
 * Solo se incluye al compilar con VITE_DEMO=true (`npm run build:demo`). La versión real usa el servidor.
 * Reproduce las reglas principales (permisos, capacidad, estados, deshacer) para que la demo sea fiel,
 * pero NO es una medida de seguridad: todo vive en el localStorage de quien la abre.
 */
import { ApiError } from '../api';
import { googleMapsUrl, parseMapsLink } from '../../../../shared/maps-link.ts';

type Id = string;
const KEY = 'uce-demo-v2';
const RESEED_HOURS = 12;
const uid = () => crypto.randomUUID();
const dayOffset = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const now = () => new Date().toISOString();
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

// ---------- Permisos y roles (idénticos a las migraciones del servidor) ----------

const PERMISSIONS: Record<string, string> = {
  'users.view': 'Ver usuarios',
  'users.manage': 'Gestionar usuarios, roles y permisos',
  'tables.view': 'Ver mesas',
  'tables.create': 'Crear mesas',
  'tables.edit': 'Editar y finalizar las mesas que organiza',
  'tables.delete': 'Borrar las mesas que organiza',
  'tables.manage': 'Gestionar cualquier mesa y forzar su estado',
  'tables.attendees.view': 'Ver la lista de asistentes de una mesa',
  'people.view': 'Ver personas',
  'people.manage': 'Gestionar personas',
  'signatures.view': 'Ver firmas',
  'signatures.manage': 'Gestionar firmas',
  'sales.manage': 'Gestionar catálogo y ventas',
  'events.create': 'Crear eventos',
  'events.edit': 'Editar eventos',
  'documents.manage': 'Gestionar la biblioteca',
  'security.view': 'Ver registros y alertas de seguridad',
  'security.manage': 'Acciones de protección',
  'settings.manage': 'Activar o desactivar funciones de la app',
};
const ALL = Object.keys(PERMISSIONS);

interface Role { id: Id; key: string; name: string; description: string; isDefault: boolean; permissionKeys: string[]; createdAt: string }
interface User { id: Id; email: string; displayName: string; status: 'pending' | 'active' | 'disabled'; createdAt: string; roleIds: Id[]; permissionKeys: string[] }
interface Table { id: Id; name: string; organizerId: Id; description: string; zone: string; address: string; lat: number | null; lng: number | null; mapsUrl: string | null; wikidata: string | null; image: { url: string; creditUrl: string } | null; startsAt: string; endsAt: string; maxAttendees: number; statusOverride: string | null; createdAt: string }
interface Attendance { tableId: Id; userId: Id; attendedAt: string; cancelledAt: string | null }
interface Person { id: Id; name: string; phone: string | null; email: string | null; location: string | null; consentPurpose: string; consentAt: string; createdBy: Id; createdAt: string }
interface TablePerson { id: Id; tableId: Id; personId: Id; createdBy: Id; createdAt: string }
interface FormField { key: string; label: string; type: 'text' | 'number' | 'date' | 'checkbox'; required: boolean }
interface Campaign { id: Id; name: string; description: string; status: 'active' | 'closed'; startsOn: string | null; endsOn: string | null; cover: string | null; formSchema: FormField[]; createdAt: string }
interface Signature { id: Id; campaignId: Id; tableId: Id | null; personId: Id | null; method: 'physical' | 'digital'; date: string; reviewStatus: 'pending' | 'valid' | 'rejected'; data: Record<string, unknown>; createdBy: Id; createdAt: string }
interface Product { id: Id; name: string; category: string; subcategory: string; description: string; priceCents: number; active: boolean }
interface Sale { id: Id; tableId: Id; totalCents: number; items: { productId: Id; quantity: number; unitPriceCents: number }[]; createdBy: Id; createdAt: string }
interface Propaganda { id: Id; tableId: Id; materialType: string; quantity: number; createdBy: Id; createdAt: string }
interface LogEntry { id: number; type: string; severity: 'info' | 'warning' | 'critical'; actorId: Id | null; targetId: string | null; description: string; createdAt: string }

interface State {
  seededAt: string;
  currentUserId: Id | null;
  roles: Role[];
  users: User[];
  tables: Table[];
  attendance: Attendance[];
  people: Person[];
  tablePeople: TablePerson[];
  campaigns: Campaign[];
  signatures: Signature[];
  products: Product[];
  sales: Sale[];
  propaganda: Propaganda[];
  flags: { signatures_enabled: boolean; affiliation_enabled: boolean };
  log: LogEntry[];
}

/** Cuentas de la demo (sin contraseña: se entra eligiendo una). */
export const DEMO_ACCOUNTS = [
  { email: 'usuario@demo.local', label: 'Usuario registrado', hint: 'Ver mesas, asistir y registrar' },
  { email: 'creador@demo.local', label: 'Creador de mesas', hint: 'Además, crear y gestionar sus mesas' },
  { email: 'admin@demo.local', label: 'Administración', hint: 'Todo: usuarios, catálogo, campañas, seguridad' },
];

function seed(): State {
  const role = (key: string, name: string, description: string, perms: string[], isDefault = false): Role => ({
    id: uid(), key, name, description, isDefault, permissionKeys: perms, createdAt: now(),
  });
  const roles = [
    role('registered', 'Usuario registrado', 'Ver información, eventos y mesas; asistir a mesas', ['tables.view'], true),
    role('affiliate', 'Afiliado', 'Funciones de afiliado (por definir). Lo asigna un administrador', ['tables.view']),
    role('table_creator', 'Creador de mesas', 'Crear y gestionar sus mesas', ['tables.view', 'tables.create', 'tables.edit', 'tables.delete', 'tables.attendees.view']),
    role('admin', 'Administrador', 'Usuarios, roles, contenidos, mesas y eventos', ALL.filter((k) => !k.startsWith('security.'))),
    role('security_admin', 'Admin. de seguridad', 'Registros, alertas, incidentes y acciones de protección', ['security.view', 'security.manage', 'users.view', 'tables.view']),
  ];
  const r = (key: string) => roles.find((x) => x.key === key)!.id;
  const user = (email: string, displayName: string, roleKeys: string[]): User => ({
    id: uid(), email, displayName, status: 'active', createdAt: now(), roleIds: roleKeys.map(r), permissionKeys: [],
  });
  const users = [
    user('usuario@demo.local', 'Usuario Demo', ['registered']),
    user('creador@demo.local', 'Creadora Demo', ['registered', 'table_creator']),
    user('admin@demo.local', 'Admin Demo', ['registered', 'admin', 'security_admin']),
    user('marta@demo.local', 'Marta Ejemplo', ['registered', 'affiliate']),
  ];
  const creator = users[1].id;
  const table = (name: string, zone: string, address: string, start: number, end: number, max: number, lat: number | null = null, lng: number | null = null): Table => ({
    id: uid(), name, organizerId: creator, description: 'Mesa de demostración con datos ficticios.', zone, address,
    lat, lng, mapsUrl: null, wikidata: null, image: null,
    startsAt: inHours(start), endsAt: inHours(end), maxAttendees: max, statusOverride: null, createdAt: now(),
  });
  const tables = [
    table('Mesa informativa Plaza Mayor', 'Centro', 'Plaza Mayor, junto a la fuente', -1, 2, 10, 40.4155, -3.7074),
    table('Mesa en la facultad', 'Universidad', 'Entrada principal del campus', 20, 23, 6, 40.4502, -3.7271),
    table('Mesa del mercado', 'Barrio Norte', 'Puerta del mercado municipal', -170, -167, 8),
  ];
  const product = (name: string, category: string, subcategory: string, priceCents: number): Product => ({
    id: uid(), name, category, subcategory, description: '', priceCents, active: true,
  });
  const products = [
    product('Periódico', 'publications', 'Periódicos', 150),
    product('Revista mensual', 'publications', 'Revistas', 300),
    product('Pegatina', 'souvenirs', 'Pegatinas', 50),
    product('Chapa', 'souvenirs', 'Chapas', 100),
    product('Pack electoral', 'electoral_packs', '', 500),
  ];
  // Historia de la mesa finalizada, para que el historial tenga datos.
  const past = tables[2];
  const attendance: Attendance[] = [users[1], users[3]].map((u) => ({ tableId: past.id, userId: u.id, attendedAt: past.startsAt, cancelledAt: null }));
  attendance.push({ tableId: tables[0].id, userId: users[3].id, attendedAt: now(), cancelledAt: null });
  const sales: Sale[] = [
    { id: uid(), tableId: past.id, totalCents: 400, items: [{ productId: products[0].id, quantity: 2, unitPriceCents: 150 }, { productId: products[3].id, quantity: 1, unitPriceCents: 100 }], createdBy: creator, createdAt: past.startsAt },
  ];
  const propaganda: Propaganda[] = [{ id: uid(), tableId: past.id, materialType: 'flyers', quantity: 60, createdBy: creator, createdAt: past.startsAt }];

  return {
    seededAt: now(),
    currentUserId: null,
    roles,
    users,
    tables,
    attendance,
    people: [],
    tablePeople: [],
    campaigns: [
      {
        id: uid(), name: 'Campaña de ejemplo', description: 'Campaña ficticia para probar la herramienta de firmas.', status: 'active', createdAt: now(),
        startsOn: dayOffset(-3), endsOn: dayOffset(14), cover: null,
        formSchema: [
          { key: 'nombre', label: 'Nombre y apellidos', type: 'text', required: true },
          { key: 'municipio', label: 'Municipio', type: 'text', required: false },
          { key: 'acepta', label: 'Apoya la iniciativa', type: 'checkbox', required: true },
        ],
      },
      {
        id: uid(), name: 'Iniciativa ficticia de primavera', description: 'Campaña de ejemplo que empieza más adelante.', status: 'active',
        createdAt: now(), startsOn: dayOffset(10), endsOn: dayOffset(60), cover: null,
        formSchema: [{ key: 'nombre', label: 'Nombre y apellidos', type: 'text', required: true }],
      },
    ],
    signatures: [],
    products,
    sales,
    propaganda,
    flags: { signatures_enabled: true, affiliation_enabled: false },
    log: [],
  };
}

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as State;
      // Las mesas de ejemplo dependen de la hora: pasado un tiempo se regenera la demo.
      if (Date.now() - new Date(s.seededAt).getTime() < RESEED_HOURS * 3_600_000) return s;
    }
  } catch {
    /* demo corrupta: se regenera */
  }
  return seed();
}

let db = load();
const save = () => localStorage.setItem(KEY, JSON.stringify(db));

export function resetDemo() {
  const keepUser = db.currentUserId ? db.users.find((u) => u.id === db.currentUserId)?.email : null;
  db = seed();
  if (keepUser) db.currentUserId = db.users.find((u) => u.email === keepUser)?.id ?? null;
  save();
}

// ---------- Utilidades ----------

const err = (status: number, code: string, message: string, fields?: Record<string, string>, details?: Record<string, unknown>) =>
  new ApiError(status, code, message, fields ?? {}, { code, message, ...details });
const bad = (message: string, fields?: Record<string, string>) => err(400, 'validation', message, fields);
const notFound = (m = 'No lo hemos encontrado.') => err(404, 'not_found', m);
const forbidden = (m = 'No tienes permiso para hacer esto.') => err(403, 'forbidden', m);

function me(): User {
  const u = db.users.find((x) => x.id === db.currentUserId && x.status === 'active');
  if (!u) throw err(401, 'unauthorized', 'Tienes que iniciar sesión.');
  return u;
}
function permsOf(u: User): Set<string> {
  const set = new Set(u.permissionKeys);
  for (const rid of u.roleIds) db.roles.find((r) => r.id === rid)?.permissionKeys.forEach((p) => set.add(p));
  return set;
}
const can = (p: string) => permsOf(me()).has(p);
function need(...p: string[]) {
  if (!p.some(can)) {
    log('access_denied', 'warning', null, p.join('|'));
    throw forbidden();
  }
}
function log(type: string, severity: LogEntry['severity'] = 'info', targetId: string | null = null, description = '') {
  db.log.unshift({ id: (db.log[0]?.id ?? 0) + 1, type, severity, actorId: db.currentUserId, targetId, description, createdAt: now() });
  db.log = db.log.slice(0, 300);
}

function status(t: Table) {
  if (t.statusOverride) return t.statusOverride;
  const n = Date.now();
  return n < Date.parse(t.startsAt) ? 'upcoming' : n < Date.parse(t.endsAt) ? 'active' : 'finished';
}
const activeAttendees = (tableId: Id) => db.attendance.filter((a) => a.tableId === tableId && !a.cancelledAt);

function tableApi(t: Table) {
  const u = me();
  const st = status(t);
  const isOrganizer = t.organizerId === u.id;
  const manage = can('tables.manage');
  const sales = db.sales.filter((s) => s.tableId === t.id);
  return {
    id: t.id, name: t.name, description: t.description, zone: t.zone, address: t.address, lat: t.lat, lng: t.lng,
    mapsUrl: t.mapsUrl ?? (t.lat !== null && t.lng !== null ? googleMapsUrl(t.lat, t.lng) : null),
    wikidata: t.wikidata, image: t.image,
    organizer: { id: t.organizerId, displayName: db.users.find((x) => x.id === t.organizerId)?.displayName ?? '—' },
    startsAt: t.startsAt, endsAt: t.endsAt, maxAttendees: t.maxAttendees, attendeeCount: activeAttendees(t.id).length,
    status: st, statusForced: t.statusOverride !== null, attending: activeAttendees(t.id).some((a) => a.userId === u.id), createdAt: t.createdAt,
    summary: {
      people: db.tablePeople.filter((x) => x.tableId === t.id).length,
      signatures: db.signatures.filter((x) => x.tableId === t.id).length,
      sales: sales.length,
      units: sales.reduce((n, s) => n + s.items.reduce((m, i) => m + i.quantity, 0), 0),
      revenueCents: sales.reduce((n, s) => n + s.totalCents, 0),
      material: db.propaganda.filter((x) => x.tableId === t.id).reduce((n, p) => n + p.quantity, 0),
    },
    can: {
      edit: manage || (st !== 'finished' && isOrganizer && can('tables.edit')),
      finish: st !== 'finished' && (manage || (isOrganizer && can('tables.edit'))),
      delete: manage || (isOrganizer && can('tables.delete')),
      forceStatus: manage,
      viewAttendees: can('tables.attendees.view'),
    },
  };
}
const getTable = (id: Id) => db.tables.find((t) => t.id === id) ?? (() => { throw notFound('Esta mesa no existe o se ha borrado.'); })();

function validateTable(b: any) {
  const fields: Record<string, string> = {};
  const name = String(b.name ?? '').trim();
  if (!name) fields.name = 'Escribe el nombre de la mesa.';
  const start = Date.parse(b.startsAt);
  const end = Date.parse(b.endsAt);
  if (!b.startsAt || Number.isNaN(start)) fields.startsAt = 'Indica cuándo empieza.';
  if (!b.endsAt || Number.isNaN(end)) fields.endsAt = 'Indica cuándo termina.';
  else if (!fields.startsAt && end <= start) fields.endsAt = 'Tiene que terminar después de empezar.';
  const max = Number(b.maxAttendees);
  if (!Number.isInteger(max) || max < 1) fields.maxAttendees = 'Tiene que haber al menos 1 plaza.';
  else if (max > 1000) fields.maxAttendees = 'Máximo 1000 plazas.';
  const mapsUrl = String(b.mapsUrl ?? '').trim() || null;
  if (mapsUrl && parseMapsLink(mapsUrl).kind === 'invalid') fields.mapsUrl = 'No es un enlace de Google Maps.';
  if (Object.keys(fields).length) throw bad('Revisa los campos marcados.', fields);
  return {
    mapsUrl, wikidata: /^Q\d+$/.test(b.wikidata ?? '') ? (b.wikidata as string) : null,
    name, description: String(b.description ?? '').trim(), zone: String(b.zone ?? '').trim(), address: String(b.address ?? '').trim(),
    lat: b.lat ?? null, lng: b.lng ?? null, startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(), maxAttendees: max,
  };
}

function assertCanRecord(tableId: Id) {
  const t = getTable(tableId);
  const attending = activeAttendees(tableId).some((a) => a.userId === me().id);
  if (!attending && !can('tables.manage')) throw forbidden('Para registrar en esta mesa tienes que asistir a ella.');
  if (status(t) !== 'active') throw err(409, 'table_not_active', 'Solo se puede registrar actividad mientras la mesa está activa.');
}
function assertCanUndo(row: { createdBy: Id; tableId: Id | null }) {
  if (row.createdBy !== me().id && !can('tables.manage')) throw forbidden('Solo quien hizo el registro puede deshacerlo.');
  const t = row.tableId ? db.tables.find((x) => x.id === row.tableId) : undefined;
  if ((!t || status(t) !== 'active') && !can('tables.manage')) throw err(409, 'table_not_active', 'La mesa ya ha terminado: pide a un administrador que lo corrija.');
}

const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');
function hint(p: Person) {
  const parts: string[] = [];
  const d = digits(p.phone);
  if (d) parts.push(`tel. ···${d.slice(-2)}`);
  if (p.email) {
    const [user, domain] = p.email.split('@');
    parts.push(`${user[0]}···@${domain}`);
  }
  if (p.location) parts.push(p.location);
  return parts.join(' · ');
}
const masked = (p: Person) => ({ id: p.id, name: p.name, hint: hint(p) });
const fullPerson = (p: Person) => ({ id: p.id, name: p.name, phone: p.phone, email: p.email, location: p.location, consentPurpose: p.consentPurpose, consentAt: p.consentAt, createdAt: p.createdAt });
const FULL_ID = /\b\d{8}\s*-?\s*[A-Za-z]\b|\b[XYZxyz]\s*-?\s*\d{7}\s*-?\s*[A-Za-z]\b/;
const signaturesOn = () => {
  if (!db.flags.signatures_enabled) throw err(403, 'feature_disabled', 'Esta función está desactivada. Habla con un administrador.');
};

/** En la demo no hay servidor: la foto se pide directamente a Wikidata/Commons. */
async function placePhoto(wikidata: string | null): Promise<Table['image']> {
  if (!wikidata) return null;
  try {
    const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&origin=*&property=P18&entity=${wikidata}`);
    const file: string | undefined = (await r.json())?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
    if (!file) return null;
    const name = encodeURIComponent(file.replace(/ /g, '_'));
    return { url: `https://commons.wikimedia.org/wiki/Special:FilePath/${name}?width=800`, creditUrl: `https://commons.wikimedia.org/wiki/File:${name}` };
  } catch {
    return null;
  }
}

// ---------- Rutas ----------

type Handler = (p: Record<string, string>, body: any, query: URLSearchParams) => unknown;
const routes: [string, RegExp, string[], Handler][] = [];
function route(method: string, pattern: string, h: Handler) {
  const names: string[] = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, n) => (names.push(n), '([^/]+)')) + '$');
  routes.push([method, re, names, h]);
}

const unavailable = () => {
  throw bad('No disponible en la demo: aquí se entra eligiendo una cuenta de ejemplo.');
};

// Autenticación
route('GET', '/auth/me', () => {
  const u = db.users.find((x) => x.id === db.currentUserId && x.status === 'active');
  return { user: u ? { id: u.id, email: u.email, displayName: u.displayName, permissions: [...permsOf(u)].sort() } : null };
});
route('POST', '/auth/login', (_p, b) => {
  const u = db.users.find((x) => x.email === String(b.email ?? '').toLowerCase());
  if (!u) throw err(401, 'invalid_credentials', 'Elige una de las cuentas de ejemplo.');
  if (u.status === 'disabled') throw err(403, 'account_disabled', 'Tu cuenta está desactivada. Habla con un administrador.');
  db.currentUserId = u.id;
  log('login_success');
  return { ok: true };
});
route('POST', '/auth/logout', () => {
  if (db.currentUserId) log('logout');
  db.currentUserId = null;
  return { ok: true };
});
for (const p of ['/auth/register', '/auth/forgot-password', '/auth/reset-password', '/auth/verify-email', '/auth/resend-verification', '/account/password']) {
  route('POST', p, unavailable);
}

// Mi cuenta
route('PATCH', '/account', (_p, b) => {
  const name = String(b.displayName ?? '').trim();
  if (!name) throw bad('Revisa los campos marcados.', { displayName: 'Escribe tu nombre.' });
  me().displayName = name.slice(0, 80);
  return { ok: true };
});
route('GET', '/account/sessions', () => ({
  sessions: [{ id: 'demo', createdAt: db.seededAt, lastSeenAt: now(), device: 'Este navegador (demo)', current: true }],
}));
route('POST', '/account/sessions/revoke-others', () => ({ ok: true }));

// Mesas
route('GET', '/tables', (_p, _b, q) => {
  need('tables.view');
  const finished = q.get('scope') === 'finished';
  const list = db.tables.filter((t) => (status(t) === 'finished') === finished);
  list.sort((a, b) => (finished ? -1 : 1) * a.startsAt.localeCompare(b.startsAt));
  return { tables: list.map(tableApi) };
});
route('GET', '/tables/:id', (p) => ({ table: tableApi(getTable(p.id)) }));
route('POST', '/tables', async (_p, b) => {
  need('tables.create');
  const v = validateTable(b);
  const t: Table = { id: uid(), organizerId: me().id, statusOverride: null, createdAt: now(), image: await placePhoto(v.wikidata), ...v };
  db.tables.push(t);
  return { table: tableApi(t) };
});
route('PUT', '/tables/:id', async (p, b) => {
  const t = getTable(p.id);
  if (!tableApi(t).can.edit) throw forbidden(status(t) === 'finished' ? 'La mesa ya ha terminado. Solo un administrador puede corregirla.' : undefined);
  const v = validateTable(b);
  const count = activeAttendees(t.id).length;
  if (v.maxAttendees < count) throw bad('Hay más asistentes que plazas.', { maxAttendees: `Ya hay ${count} asistentes: no puedes poner menos plazas.` });
  if (v.wikidata !== t.wikidata) t.image = await placePhoto(v.wikidata);
  Object.assign(t, v);
  return { table: tableApi(t) };
});
route('DELETE', '/tables/:id', (p) => {
  const t = getTable(p.id);
  if (!tableApi(t).can.delete) throw forbidden();
  db.tables = db.tables.filter((x) => x.id !== t.id);
  db.attendance = db.attendance.filter((a) => a.tableId !== t.id);
  log('table_deleted', 'warning', t.id, t.name);
  return { ok: true };
});
route('POST', '/tables/:id/finish', (p) => {
  const t = getTable(p.id);
  if (!tableApi(t).can.finish) throw forbidden();
  if (Date.now() > Date.parse(t.startsAt)) {
    t.endsAt = now();
    t.statusOverride = null;
  } else t.statusOverride = 'finished';
  log('table_finished', 'info', t.id);
  return { table: tableApi(t) };
});
route('PUT', '/tables/:id/status', (p, b) => {
  need('tables.manage');
  const t = getTable(p.id);
  t.statusOverride = b.status ?? null;
  log('table_status_forced', 'warning', t.id);
  return { table: tableApi(t) };
});
route('POST', '/tables/:id/attend', (p) => {
  const t = getTable(p.id);
  if (status(t) === 'finished') throw err(409, 'table_finished', 'Esta mesa ya ha terminado.');
  const u = me();
  const existing = db.attendance.find((a) => a.tableId === t.id && a.userId === u.id);
  if (existing && !existing.cancelledAt) return { table: tableApi(t) };
  if (activeAttendees(t.id).length >= t.maxAttendees) throw err(409, 'table_full', 'No quedan plazas en esta mesa.');
  if (existing) {
    existing.cancelledAt = null;
    existing.attendedAt = now();
  } else db.attendance.push({ tableId: t.id, userId: u.id, attendedAt: now(), cancelledAt: null });
  return { table: tableApi(t) };
});
route('DELETE', '/tables/:id/attend', (p) => {
  const t = getTable(p.id);
  if (status(t) === 'finished') throw err(409, 'table_finished', 'La mesa ya ha terminado: no se puede cancelar la asistencia.');
  const a = activeAttendees(t.id).find((x) => x.userId === me().id);
  if (a) a.cancelledAt = now();
  return { table: tableApi(t) };
});
route('GET', '/tables/:id/attendees', (p) => {
  need('tables.attendees.view');
  getTable(p.id);
  return {
    attendees: activeAttendees(p.id).map((a) => ({ userId: a.userId, displayName: db.users.find((u) => u.id === a.userId)?.displayName ?? '—', attendedAt: a.attendedAt })),
  };
});

// Personas
route('GET', '/people/search', (_p, _b, q) => {
  const term = (q.get('q') ?? '').trim();
  if (term.length < 2) throw bad('Revisa los campos marcados.', { q: 'Escribe al menos 2 letras.' });
  if (!can('people.view')) assertCanRecord(q.get('tableId') ?? '');
  const d = digits(term);
  const lower = term.toLowerCase();
  return {
    people: db.people
      .filter((p) => p.name.toLowerCase().includes(lower) || (d.length >= 3 && digits(p.phone).includes(d)) || p.email?.toLowerCase() === lower)
      .slice(0, 8)
      .map(masked),
  };
});
route('POST', '/tables/:tableId/people', (p, b) => {
  assertCanRecord(p.tableId);
  let person: Person;
  if (b.personId) {
    person = db.people.find((x) => x.id === b.personId) ?? (() => { throw notFound('Esta persona ya no existe.'); })();
  } else {
    const fields: Record<string, string> = {};
    const name = String(b.name ?? '').trim();
    if (!name) fields.name = 'Escribe el nombre.';
    const phone = String(b.phone ?? '').trim() || null;
    const email = String(b.email ?? '').trim().toLowerCase() || null;
    if (phone && !/^[+\d\s().-]{6,30}$/.test(phone)) fields.phone = 'Escribe un teléfono válido.';
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fields.email = 'Escribe un correo válido.';
    if (b.consent !== true) fields.consent = 'Marca la casilla: la persona tiene que dar su consentimiento.';
    if (Object.keys(fields).length) throw bad('Revisa los campos marcados.', fields);
    if (!b.confirmNew) {
      const dups = db.people.filter((x) => (phone && digits(x.phone) === digits(phone)) || (email && x.email === email));
      if (dups.length) throw err(409, 'possible_duplicate', 'Puede que esta persona ya esté registrada.', undefined, { candidates: dups.slice(0, 5).map(masked) });
    }
    person = { id: uid(), name, phone, email, location: String(b.location ?? '').trim() || null, consentPurpose: 'Recibir información de UCE', consentAt: now(), createdBy: me().id, createdAt: now() };
    db.people.push(person);
  }
  const already = db.tablePeople.find((x) => x.tableId === p.tableId && x.personId === person.id);
  if (already) return { person: { id: person.id, name: person.name }, recordId: null, alreadyRegistered: true };
  const rec: TablePerson = { id: uid(), tableId: p.tableId, personId: person.id, createdBy: me().id, createdAt: now() };
  db.tablePeople.push(rec);
  return { person: { id: person.id, name: person.name }, recordId: rec.id, alreadyRegistered: false };
});
route('DELETE', '/table-people/:id', (p) => {
  const rec = db.tablePeople.find((x) => x.id === p.id) ?? (() => { throw notFound(); })();
  assertCanUndo(rec);
  db.tablePeople = db.tablePeople.filter((x) => x.id !== rec.id);
  const used = db.tablePeople.some((x) => x.personId === rec.personId) || db.signatures.some((s) => s.personId === rec.personId);
  const person = db.people.find((x) => x.id === rec.personId);
  if (person && !used && person.createdBy === me().id) db.people = db.people.filter((x) => x.id !== person.id);
  return { ok: true };
});
route('GET', '/people', (_p, _b, q) => {
  need('people.view');
  const term = (q.get('q') ?? '').toLowerCase();
  return { people: db.people.filter((x) => !term || x.name.toLowerCase().includes(term) || x.email?.includes(term)).map(fullPerson) };
});
const getPerson = (id: Id) => db.people.find((x) => x.id === id) ?? (() => { throw notFound('Esta persona no existe.'); })();
route('GET', '/people/:id', (p) => {
  need('people.view');
  const person = getPerson(p.id);
  return {
    person: fullPerson(person),
    tables: db.tablePeople.filter((x) => x.personId === person.id).map((x) => ({ id: x.tableId, name: db.tables.find((t) => t.id === x.tableId)?.name ?? '—', registeredAt: x.createdAt })),
  };
});
route('GET', '/people/:id/export', (p) => {
  need('people.manage');
  const person = getPerson(p.id);
  return { person: fullPerson(person), tables: db.tablePeople.filter((x) => x.personId === person.id), signatures: db.signatures.filter((s) => s.personId === person.id).map((s) => ({ campaign: s.campaignId, date: s.date })) };
});
route('PATCH', '/people/:id', (p, b) => {
  need('people.manage');
  const person = getPerson(p.id);
  if (!String(b.name ?? '').trim()) throw bad('Revisa los campos marcados.', { name: 'Escribe el nombre.' });
  Object.assign(person, { name: b.name.trim(), phone: b.phone || null, email: b.email || null, location: b.location || null });
  return { ok: true };
});
route('DELETE', '/people/:id', (p) => {
  need('people.manage');
  getPerson(p.id);
  db.people = db.people.filter((x) => x.id !== p.id);
  db.tablePeople = db.tablePeople.filter((x) => x.personId !== p.id);
  db.signatures.forEach((s) => s.personId === p.id && (s.personId = null));
  return { ok: true };
});

// Firmas
const today = () => dayOffset(0);
const isCurrent = (c: Campaign) => c.status === 'active' && (!c.startsOn || c.startsOn <= today()) && (!c.endsOn || c.endsOn >= today());
const campaignApi = (c: Campaign) => ({
  id: c.id, name: c.name, description: c.description, status: c.status, formSchema: c.formSchema, createdAt: c.createdAt,
  startsOn: c.startsOn, endsOn: c.endsOn, current: isCurrent(c), coverUrl: c.cover,
  signatureCount: db.signatures.filter((s) => s.campaignId === c.id).length,
});
route('GET', '/campaigns', (_p, _b, q) => {
  const manager = can('signatures.manage');
  if (!manager) signaturesOn();
  const onlyCurrent = q.get('current') === '1';
  const list = db.campaigns
    .filter((c) => (onlyCurrent ? isCurrent(c) : manager || (c.status === 'active' && (!c.endsOn || c.endsOn >= today()))))
    .sort((a, b) => (a.endsOn ?? '9999').localeCompare(b.endsOn ?? '9999'));
  return { campaigns: list.map(campaignApi) };
});
const getCampaign = (id: Id) => db.campaigns.find((x) => x.id === id) ?? (() => { throw notFound('Esta campaña no existe.'); })();
route('PUT', '/campaigns/:id/cover', (p, b) => {
  need('signatures.manage');
  const c = getCampaign(p.id);
  if (typeof b !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(b)) throw bad('La imagen tiene que ser JPG, PNG o WebP.');
  c.cover = b;
  return { campaign: campaignApi(c) };
});
route('DELETE', '/campaigns/:id/cover', (p) => {
  need('signatures.manage');
  const c = getCampaign(p.id);
  c.cover = null;
  return { campaign: campaignApi(c) };
});
function campaignInput(b: any) {
  const fields: Record<string, string> = {};
  if (!String(b.name ?? '').trim()) fields.name = 'Escribe el nombre de la campaña.';
  const startsOn = b.startsOn || null;
  const endsOn = b.endsOn || null;
  if (startsOn && endsOn && endsOn < startsOn) fields.endsOn = 'Tiene que terminar después de empezar.';
  if (Object.keys(fields).length) throw bad('Revisa los campos marcados.', fields);
  return { name: b.name.trim(), description: String(b.description ?? ''), status: b.status === 'closed' ? 'closed' : 'active', startsOn, endsOn, formSchema: (b.formSchema ?? []) as FormField[] } as const;
}
route('POST', '/campaigns', (_p, b) => {
  need('signatures.manage');
  const c: Campaign = { id: uid(), createdAt: now(), cover: null, ...campaignInput(b) };
  db.campaigns.push(c);
  return { campaign: campaignApi(c) };
});
route('PUT', '/campaigns/:id', (p, b) => {
  need('signatures.manage');
  const c = db.campaigns.find((x) => x.id === p.id) ?? (() => { throw notFound(); })();
  Object.assign(c, campaignInput(b));
  return { campaign: campaignApi(c) };
});
route('POST', '/tables/:tableId/signatures', (p, b) => {
  signaturesOn();
  assertCanRecord(p.tableId);
  const c = db.campaigns.find((x) => x.id === b.campaignId) ?? (() => { throw notFound('Esta campaña no existe.'); })();
  if (!isCurrent(c)) throw bad('Esta campaña no está en curso (cerrada o fuera de sus fechas).');
  const fields: Record<string, string> = {};
  const data: Record<string, unknown> = {};
  for (const f of c.formSchema) {
    const v = b.data?.[f.key];
    const empty = v === undefined || v === '' || v === null || (f.type === 'checkbox' && v !== true);
    if (empty) {
      if (f.required) fields[`data.${f.key}`] = f.type === 'checkbox' ? 'Hay que marcar esta casilla.' : 'Este campo es obligatorio.';
      continue;
    }
    if (f.type === 'text' && FULL_ID.test(String(v))) fields[`data.${f.key}`] = 'No se pueden guardar DNI/NIE completos.';
    else data[f.key] = f.type === 'checkbox' ? true : f.type === 'number' ? Number(v) : String(v).trim();
  }
  if (Object.keys(fields).length) throw bad('Revisa los campos marcados.', fields);
  const s: Signature = { id: uid(), campaignId: c.id, tableId: p.tableId, personId: b.personId ?? null, method: b.method, date: now().slice(0, 10), reviewStatus: 'pending', data, createdBy: me().id, createdAt: now() };
  db.signatures.push(s);
  return { id: s.id };
});
const getSig = (id: Id) => db.signatures.find((x) => x.id === id) ?? (() => { throw notFound(); })();
route('DELETE', '/signatures/:id', (p) => {
  signaturesOn();
  const s = getSig(p.id);
  if (!can('signatures.manage')) assertCanUndo(s);
  db.signatures = db.signatures.filter((x) => x.id !== s.id);
  return { ok: true };
});
route('GET', '/signatures', (_p, _b, q) => {
  need('signatures.view');
  signaturesOn();
  const cid = q.get('campaignId');
  return {
    signatures: db.signatures.filter((s) => !cid || s.campaignId === cid).map((s) => ({
      id: s.id, campaignName: db.campaigns.find((c) => c.id === s.campaignId)?.name ?? '—', tableName: db.tables.find((t) => t.id === s.tableId)?.name ?? null,
      date: s.date, method: s.method, reviewStatus: s.reviewStatus, hasPerson: !!s.personId, createdAt: s.createdAt,
    })),
  };
});
route('GET', '/signatures/:id', (p) => {
  need('signatures.view');
  signaturesOn();
  const s = getSig(p.id);
  const c = db.campaigns.find((x) => x.id === s.campaignId);
  return {
    signature: {
      id: s.id, campaignName: c?.name ?? '—', tableName: db.tables.find((t) => t.id === s.tableId)?.name ?? null,
      personName: db.people.find((x) => x.id === s.personId)?.name ?? null, date: s.date, method: s.method, reviewStatus: s.reviewStatus,
      formSchema: c?.formSchema ?? [], data: s.data,
    },
  };
});
route('PATCH', '/signatures/:id/review', (p, b) => {
  need('signatures.manage');
  getSig(p.id).reviewStatus = b.status;
  return { ok: true };
});

// Catálogo, ventas y propaganda
route('GET', '/products', (_p, _b, q) => ({
  products: db.products.filter((x) => x.active || (q.get('all') === '1' && can('sales.manage'))),
}));
function productInput(b: any) {
  const fields: Record<string, string> = {};
  if (!String(b.name ?? '').trim()) fields.name = 'Escribe el nombre.';
  if (!['publications', 'souvenirs', 'electoral_packs'].includes(b.category)) fields.category = 'Elige una categoría.';
  if (!Number.isInteger(b.priceCents) || b.priceCents < 0) fields.priceCents = 'Precio no válido.';
  if (Object.keys(fields).length) throw bad('Revisa los campos marcados.', fields);
  return { name: b.name.trim(), category: b.category, subcategory: String(b.subcategory ?? ''), description: String(b.description ?? ''), priceCents: b.priceCents, active: b.active !== false };
}
route('POST', '/products', (_p, b) => {
  need('sales.manage');
  const pr: Product = { id: uid(), ...productInput(b) };
  db.products.push(pr);
  return { product: pr };
});
route('PUT', '/products/:id', (p, b) => {
  need('sales.manage');
  const pr = db.products.find((x) => x.id === p.id) ?? (() => { throw notFound('Este producto no existe.'); })();
  Object.assign(pr, productInput(b));
  return { product: pr };
});
route('POST', '/tables/:tableId/sales', (p, b) => {
  assertCanRecord(p.tableId);
  const items = (b.items ?? []) as { productId: Id; quantity: number }[];
  if (!items.length) throw bad('Añade al menos un producto.');
  const lines = items.map((i) => {
    const pr = db.products.find((x) => x.id === i.productId && x.active);
    if (!pr) throw bad('Algún producto ya no está a la venta. Recarga la página.');
    return { productId: pr.id, quantity: i.quantity, unitPriceCents: pr.priceCents };
  });
  const computed = lines.reduce((n, l) => n + l.unitPriceCents * l.quantity, 0);
  const sale: Sale = { id: uid(), tableId: p.tableId, totalCents: b.totalCents ?? computed, items: lines, createdBy: me().id, createdAt: now() };
  db.sales.push(sale);
  return { id: sale.id };
});
route('DELETE', '/sales/:id', (p) => {
  const s = db.sales.find((x) => x.id === p.id) ?? (() => { throw notFound(); })();
  assertCanUndo(s);
  db.sales = db.sales.filter((x) => x.id !== s.id);
  return { ok: true };
});
route('POST', '/tables/:tableId/propaganda', (p, b) => {
  if (!b.materialType) throw bad('Revisa los campos marcados.', { materialType: 'Elige el material.' });
  assertCanRecord(p.tableId);
  const r: Propaganda = { id: uid(), tableId: p.tableId, materialType: b.materialType, quantity: Number(b.quantity), createdBy: me().id, createdAt: now() };
  db.propaganda.push(r);
  return { id: r.id };
});
route('DELETE', '/propaganda/:id', (p) => {
  const r = db.propaganda.find((x) => x.id === p.id) ?? (() => { throw notFound(); })();
  assertCanUndo(r);
  db.propaganda = db.propaganda.filter((x) => x.id !== r.id);
  return { ok: true };
});

// Ubicación (en la demo, búsquedas directas a OpenStreetMap desde el navegador)
route('GET', '/geo/search', async (_p, _b, q) => {
  need('tables.create', 'tables.edit', 'tables.manage');
  const term = (q.get('q') ?? '').trim();
  if (term.length < 3) throw bad('Revisa los campos marcados.', { q: 'Escribe al menos 3 letras.' });
  const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: term, format: 'jsonv2', limit: '6', countrycodes: 'es', addressdetails: '1', extratags: '1', 'accept-language': 'es' })}`;
  let rows: any[];
  try {
    rows = await (await fetch(url)).json();
  } catch {
    throw err(502, 'geo_unavailable', 'El buscador de lugares no responde ahora. Prueba en un momento o pega un enlace de Google Maps.');
  }
  return {
    places: rows.map((r) => {
      const a = r.address ?? {};
      const road = [a.road ?? a.pedestrian ?? a.square, a.house_number].filter(Boolean).join(' ');
      const name = r.name || road || String(r.display_name).split(',')[0];
      return {
        label: String(r.display_name), name,
        zone: a.suburb ?? a.neighbourhood ?? a.city_district ?? a.quarter ?? a.town ?? a.village ?? a.city ?? '',
        address: [name !== road ? name : '', road, a.city ?? a.town ?? a.village].filter(Boolean).join(', '),
        lat: Number(r.lat), lng: Number(r.lon),
        wikidata: /^Q\d+$/.test(r.extratags?.wikidata ?? '') ? r.extratags.wikidata : null,
      };
    }),
  };
});
route('GET', '/geo/resolve', (_p, _b, q) => {
  const parsed = parseMapsLink(q.get('url') ?? '');
  if (parsed.kind === 'short') throw bad('En la demo no se pueden abrir enlaces cortos: ábrelo en el navegador y pega la dirección completa.', { mapsUrl: 'Pega la dirección completa del enlace.' });
  if (parsed.kind === 'invalid') throw bad(parsed.reason, { mapsUrl: parsed.reason });
  return parsed;
});

// Ajustes
route('GET', '/settings/flags', () => ({ flags: db.flags }));
route('PUT', '/settings/flags/:key', (p, b) => {
  need('settings.manage');
  if (!(p.key in db.flags)) throw notFound();
  db.flags[p.key as keyof State['flags']] = b.enabled === true;
  log('feature_flag_changed', 'critical', p.key);
  return { ok: true };
});

// Usuarios y roles
const getUser = (id: Id) => db.users.find((u) => u.id === id) ?? (() => { throw notFound('Este usuario no existe.'); })();
const notSelf = (id: Id) => {
  if (id === me().id) throw forbidden('No puedes cambiar tu propia cuenta desde aquí. Pide a otro administrador que lo haga.');
};
route('GET', '/users', (_p, _b, q) => {
  need('users.view');
  const term = (q.get('q') ?? '').toLowerCase();
  return {
    users: db.users
      .filter((u) => !term || u.displayName.toLowerCase().includes(term) || u.email.includes(term))
      .map((u) => ({ id: u.id, email: u.email, displayName: u.displayName, status: u.status, createdAt: u.createdAt, roles: u.roleIds.map((r) => db.roles.find((x) => x.id === r)?.name ?? '') })),
  };
});
route('GET', '/users/:id', (p) => {
  need('users.view');
  const u = getUser(p.id);
  return { user: { ...u, emailVerifiedAt: u.createdAt } };
});
route('PATCH', '/users/:id/status', (p, b) => {
  need('users.manage');
  notSelf(p.id);
  getUser(p.id).status = b.status;
  log(b.status === 'disabled' ? 'account_disabled' : 'account_enabled', 'warning', p.id);
  return { ok: true };
});
route('PUT', '/users/:id/roles', (p, b) => {
  need('users.manage');
  notSelf(p.id);
  const u = getUser(p.id);
  const changed = [...b.roleIds.filter((r: Id) => !u.roleIds.includes(r)), ...u.roleIds.filter((r) => !b.roleIds.includes(r))];
  if (changed.some((r: Id) => db.roles.find((x) => x.id === r)?.permissionKeys.some((k) => k.startsWith('security.'))) && !can('security.manage')) {
    throw forbidden('Solo un administrador de seguridad puede asignar permisos de seguridad.');
  }
  u.roleIds = b.roleIds;
  log('user_roles_changed', 'warning', p.id);
  return { ok: true };
});
route('PUT', '/users/:id/permissions', (p, b) => {
  need('users.manage');
  notSelf(p.id);
  const u = getUser(p.id);
  const changed = [...b.permissionKeys.filter((k: string) => !u.permissionKeys.includes(k)), ...u.permissionKeys.filter((k) => !b.permissionKeys.includes(k))];
  if (changed.some((k: string) => k.startsWith('security.')) && !can('security.manage')) {
    throw forbidden('Solo un administrador de seguridad puede asignar permisos de seguridad.');
  }
  u.permissionKeys = b.permissionKeys;
  log('user_permissions_changed', 'warning', p.id);
  return { ok: true };
});
route('GET', '/roles/permissions', () => {
  need('users.view');
  return { permissions: ALL.map((key) => ({ key, description: PERMISSIONS[key] })) };
});
route('GET', '/roles', () => {
  need('users.view');
  return { roles: db.roles.map((r) => ({ ...r, userCount: db.users.filter((u) => u.roleIds.includes(r.id)).length })) };
});
route('POST', '/roles', (_p, b) => {
  need('users.manage');
  if (!String(b.name ?? '').trim()) throw bad('Revisa los campos marcados.', { name: 'Escribe un nombre.' });
  const r: Role = { id: uid(), key: 'custom_' + uid().slice(0, 6), name: b.name.trim(), description: b.description ?? '', isDefault: false, permissionKeys: b.permissionKeys ?? [], createdAt: now() };
  db.roles.push(r);
  log('role_created', 'warning', r.id);
  return { id: r.id };
});
route('PUT', '/roles/:id', (p, b) => {
  need('users.manage');
  const r = db.roles.find((x) => x.id === p.id) ?? (() => { throw notFound('Este rol no existe.'); })();
  Object.assign(r, { name: b.name, description: b.description ?? '', permissionKeys: b.permissionKeys ?? [] });
  log('role_changed', 'warning', r.id);
  return { ok: true };
});
route('DELETE', '/roles/:id', (p) => {
  need('users.manage');
  const r = db.roles.find((x) => x.id === p.id) ?? (() => { throw notFound('Este rol no existe.'); })();
  if (r.isDefault) throw err(409, 'role_default', 'No se puede borrar el rol que se asigna al registrarse.');
  if (db.users.some((u) => u.roleIds.includes(r.id))) throw err(409, 'role_in_use', 'Quita este rol a sus usuarios antes de borrarlo.');
  db.roles = db.roles.filter((x) => x.id !== r.id);
  return { ok: true };
});

// Seguridad
route('GET', '/security/log', (_p, _b, q) => {
  need('security.view');
  const sev = q.get('severity');
  const before = Number(q.get('before') ?? Infinity);
  return {
    entries: db.log
      .filter((e) => (!sev || e.severity === sev) && e.id < before)
      .slice(0, 100)
      .map((e) => ({ ...e, ip: null, actor: e.actorId ? { id: e.actorId, displayName: db.users.find((u) => u.id === e.actorId)?.displayName ?? '—' } : null })),
  };
});

/** Punto de entrada: mismo contrato que fetch('/api' + path). */
export async function demoRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  await new Promise((r) => setTimeout(r, 120)); // latencia realista
  const url = new URL(path, 'http://demo');
  for (const [m, re, names, h] of routes) {
    if (m !== method) continue;
    const match = re.exec(url.pathname);
    if (!match) continue;
    const params = Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(match[i + 1])]));
    try {
      const result = (await h(params, body ?? {}, url.searchParams)) as T;
      save();
      return structuredClone(result);
    } catch (e) {
      save(); // los registros de seguridad (p. ej. acceso denegado) también se guardan
      throw e;
    }
  }
  throw notFound();
}
