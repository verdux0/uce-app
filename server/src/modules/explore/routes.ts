import { Router, type Request } from 'express';
import { z } from 'zod';
import { pool } from '../../db.ts';
import { denied, hasPermission, requirePermission } from '../../http/auth.ts';
import { forbidden } from '../../http/errors.ts';
import { logSecurity } from '../security/log.ts';
import { logSensitiveAccess } from '../tools/access.ts';

/**
 * Panel de datos (solo administración, permiso data.explore): consulta de solo lectura
 * de firmas, contactos, ventas, mesas, campañas y eventos, con buscador, filtros y paginación.
 *
 * Privacidad:
 * - Cada entidad exige además su permiso propio (contactos → people.view, firmas → signatures.view).
 * - El contenido cifrado de las firmas NO se muestra aquí: solo sus metadatos.
 * - Consultar o exportar contactos y firmas queda en sensitive_access_log.
 * Todas las consultas usan parámetros: el texto del usuario nunca se concatena en el SQL.
 */
export const exploreRouter = Router();
exploreRouter.use(requirePermission('data.explore'));

type ColumnType = 'text' | 'datetime' | 'date' | 'number' | 'money';
interface Column {
  key: string;
  label: string;
  sql: string;
  type?: ColumnType;
}
interface Entity {
  /** Permisos que hacen falta además de data.explore. */
  permissions: string[];
  /** Recurso para el registro de accesos sensibles (si aplica). */
  sensitive?: string;
  from: string;
  dateColumn: string;
  search: string[];
  /** Filtros admitidos: SQL con «?» donde va el valor. Los que no estén se ignoran. */
  filters: Partial<Record<'campaignId' | 'tableId' | 'userId', string>>;
  columns: Column[];
  order: string;
}

const TABLE_CAMPAIGN = `IN (SELECT table_id FROM activity_table_functions WHERE campaign_id = ?)`;

const ENTITIES: Record<string, Entity> = {
  signatures: {
    permissions: ['signatures.view'],
    sensitive: 'signature_list',
    from: `signature_records r
           JOIN signature_campaigns c ON c.id = r.campaign_id
           LEFT JOIN activity_tables t ON t.id = r.table_id
           LEFT JOIN users u ON u.id = r.created_by`,
    dateColumn: 'r.created_at',
    search: ['c.name', 't.name', 'u.display_name'],
    filters: { campaignId: 'r.campaign_id = ?', tableId: 'r.table_id = ?', userId: 'r.created_by = ?' },
    columns: [
      { key: 'createdAt', label: 'Fecha y hora', sql: 'r.created_at', type: 'datetime' },
      { key: 'campaign', label: 'Campaña', sql: 'c.name' },
      { key: 'table', label: 'Mesa', sql: 't.name' },
      { key: 'user', label: 'Registrada por', sql: 'u.display_name' },
      { key: 'method', label: 'Método', sql: `CASE r.collection_method WHEN 'physical' THEN 'En papel' ELSE 'Digital' END` },
      {
        key: 'review',
        label: 'Revisión',
        sql: `CASE r.review_status WHEN 'valid' THEN 'Válida' WHEN 'rejected' THEN 'Rechazada' ELSE 'Pendiente' END`,
      },
    ],
    order: 'r.created_at DESC',
  },
  contacts: {
    permissions: ['people.view'],
    sensitive: 'people_list',
    from: `table_people tp
           JOIN people p ON p.id = tp.person_id
           LEFT JOIN activity_tables t ON t.id = tp.table_id
           LEFT JOIN users u ON u.id = tp.created_by`,
    dateColumn: 'tp.created_at',
    search: ['p.name', 'p.email::text', 'p.phone', 'p.location', 't.name', 'u.display_name'],
    filters: { campaignId: `tp.table_id ${TABLE_CAMPAIGN}`, tableId: 'tp.table_id = ?', userId: 'tp.created_by = ?' },
    columns: [
      { key: 'createdAt', label: 'Fecha y hora', sql: 'tp.created_at', type: 'datetime' },
      { key: 'name', label: 'Nombre', sql: 'p.name' },
      { key: 'phone', label: 'Teléfono', sql: 'p.phone' },
      { key: 'email', label: 'Correo', sql: 'p.email::text' },
      { key: 'location', label: 'Localidad', sql: 'p.location' },
      { key: 'table', label: 'Mesa', sql: 't.name' },
      { key: 'user', label: 'Registrado por', sql: 'u.display_name' },
      { key: 'consent', label: 'Finalidad del consentimiento', sql: 'p.consent_purpose' },
    ],
    order: 'tp.created_at DESC',
  },
  sales: {
    permissions: [],
    from: `sales s
           LEFT JOIN activity_tables t ON t.id = s.table_id
           LEFT JOIN users u ON u.id = s.created_by`,
    dateColumn: 's.created_at',
    search: [
      't.name',
      'u.display_name',
      `(SELECT string_agg(pr.name, ' ') FROM sale_items si JOIN products pr ON pr.id = si.product_id WHERE si.sale_id = s.id)`,
    ],
    filters: { campaignId: `s.table_id ${TABLE_CAMPAIGN}`, tableId: 's.table_id = ?', userId: 's.created_by = ?' },
    columns: [
      { key: 'createdAt', label: 'Fecha y hora', sql: 's.created_at', type: 'datetime' },
      { key: 'table', label: 'Mesa', sql: 't.name' },
      { key: 'user', label: 'Registrada por', sql: 'u.display_name' },
      {
        key: 'products',
        label: 'Productos',
        sql: `(SELECT string_agg(pr.name || ' ×' || si.quantity, ', ' ORDER BY pr.name)
                 FROM sale_items si JOIN products pr ON pr.id = si.product_id WHERE si.sale_id = s.id)`,
      },
      {
        key: 'units',
        label: 'Unidades',
        sql: '(SELECT coalesce(sum(si.quantity), 0)::int FROM sale_items si WHERE si.sale_id = s.id)',
        type: 'number',
      },
      { key: 'total', label: 'Total', sql: 's.total_cents', type: 'money' },
    ],
    order: 's.created_at DESC',
  },
  tables: {
    permissions: ['tables.view'],
    from: `activity_tables t JOIN users u ON u.id = t.organizer_id`,
    dateColumn: 't.starts_at',
    search: ['t.name', 't.zone', 't.address', 'u.display_name'],
    filters: { campaignId: `t.id ${TABLE_CAMPAIGN}`, tableId: 't.id = ?', userId: 't.organizer_id = ?' },
    columns: [
      { key: 'name', label: 'Mesa', sql: 't.name' },
      { key: 'zone', label: 'Zona', sql: 't.zone' },
      { key: 'startsAt', label: 'Empieza', sql: 't.starts_at', type: 'datetime' },
      { key: 'endsAt', label: 'Termina', sql: 't.ends_at', type: 'datetime' },
      { key: 'organizer', label: 'Organiza', sql: 'u.display_name' },
      {
        key: 'status',
        label: 'Estado',
        sql: `CASE table_status(t.starts_at, t.ends_at, t.status_override)
                WHEN 'active' THEN 'Activa' WHEN 'upcoming' THEN 'Próxima' ELSE 'Finalizada' END`,
      },
      {
        key: 'functions',
        label: 'Funciones',
        sql: `(SELECT string_agg(ft.name || coalesce(' (' || c.name || ')', ''), ', ' ORDER BY ft.sort_order)
                 FROM activity_table_functions f JOIN table_function_types ft ON ft.key = f.function_key
                 LEFT JOIN signature_campaigns c ON c.id = f.campaign_id WHERE f.table_id = t.id)`,
      },
      {
        key: 'attendees',
        label: 'Asistentes',
        sql: '(SELECT count(*)::int FROM table_attendance a WHERE a.table_id = t.id AND a.cancelled_at IS NULL)',
        type: 'number',
      },
      { key: 'contacts', label: 'Contactos', sql: '(SELECT count(*)::int FROM table_people x WHERE x.table_id = t.id)', type: 'number' },
      {
        key: 'signatures',
        label: 'Firmas',
        sql: '(SELECT count(*)::int FROM signature_records x WHERE x.table_id = t.id)',
        type: 'number',
      },
      { key: 'sales', label: 'Ventas', sql: '(SELECT count(*)::int FROM sales x WHERE x.table_id = t.id)', type: 'number' },
      {
        key: 'revenue',
        label: 'Ingresos',
        sql: '(SELECT coalesce(sum(x.total_cents), 0)::int FROM sales x WHERE x.table_id = t.id)',
        type: 'money',
      },
    ],
    order: 't.starts_at DESC',
  },
  campaigns: {
    permissions: [],
    from: `signature_campaigns c LEFT JOIN users u ON u.id = c.created_by`,
    dateColumn: 'c.created_at',
    search: ['c.name', 'c.description'],
    filters: {
      campaignId: 'c.id = ?',
      tableId: 'c.id IN (SELECT campaign_id FROM activity_table_functions WHERE table_id = ?)',
      userId: 'c.created_by = ?',
    },
    columns: [
      { key: 'name', label: 'Campaña', sql: 'c.name' },
      { key: 'status', label: 'Estado', sql: `CASE c.status WHEN 'active' THEN 'Activa' ELSE 'Cerrada' END` },
      { key: 'startsOn', label: 'Inicio', sql: 'c.starts_on', type: 'date' },
      { key: 'endsOn', label: 'Fin', sql: 'c.ends_on', type: 'date' },
      { key: 'goal', label: 'Objetivo', sql: 'c.goal', type: 'number' },
      {
        key: 'signatures',
        label: 'Firmas',
        sql: '(SELECT count(*)::int FROM signature_records r WHERE r.campaign_id = c.id)',
        type: 'number',
      },
      {
        key: 'tables',
        label: 'Mesas',
        sql: '(SELECT count(*)::int FROM activity_table_functions f WHERE f.campaign_id = c.id)',
        type: 'number',
      },
      { key: 'createdBy', label: 'Creada por', sql: 'u.display_name' },
      { key: 'createdAt', label: 'Creada', sql: 'c.created_at', type: 'datetime' },
    ],
    order: 'c.created_at DESC',
  },
  events: {
    permissions: [],
    from: `events e JOIN event_categories ec ON ec.key = e.category LEFT JOIN users u ON u.id = e.created_by`,
    dateColumn: 'e.starts_at',
    search: ['e.title', 'e.description', 'e.place', 'ec.name'],
    filters: { userId: 'e.created_by = ?' },
    columns: [
      { key: 'title', label: 'Evento', sql: 'e.title' },
      { key: 'category', label: 'Categoría', sql: 'ec.name' },
      { key: 'startsAt', label: 'Empieza', sql: 'e.starts_at', type: 'datetime' },
      { key: 'endsAt', label: 'Termina', sql: 'e.ends_at', type: 'datetime' },
      { key: 'place', label: 'Lugar', sql: 'e.place' },
      { key: 'createdBy', label: 'Creado por', sql: 'u.display_name' },
    ],
    order: 'e.starts_at DESC',
  },
};

export const EXPLORE_ENTITIES = Object.keys(ENTITIES);
const PAGE_SIZE = 25;
const EXPORT_LIMIT = 5000;

const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .catch(undefined);

const querySchema = z.object({
  q: z.string().trim().max(100).optional(),
  from: isoDay,
  to: isoDay,
  campaignId: z.uuid().optional().catch(undefined),
  tableId: z.uuid().optional().catch(undefined),
  userId: z.uuid().optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  export: z.literal('1').optional(),
});

/** Construye el WHERE con parámetros numerados ($1, $2…). */
function buildWhere(entity: Entity, f: z.infer<typeof querySchema>) {
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  const where: string[] = [];
  if (f.q) {
    const like = p(`%${f.q.replace(/[\\%_]/g, '\\$&')}%`);
    where.push(`(${entity.search.map((col) => `${col} ILIKE ${like}`).join(' OR ')})`);
  }
  // Días completos en la hora de España.
  if (f.from) where.push(`${entity.dateColumn} >= (${p(f.from)}::date)::timestamp AT TIME ZONE 'Europe/Madrid'`);
  if (f.to) where.push(`${entity.dateColumn} < (${p(f.to)}::date + 1)::timestamp AT TIME ZONE 'Europe/Madrid'`);
  for (const key of ['campaignId', 'tableId', 'userId'] as const) {
    const sql = entity.filters[key];
    if (sql && f[key]) where.push(sql.replace('?', p(f[key])));
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

async function assertEntityAccess(req: Request, entity: Entity) {
  const missing = entity.permissions.filter((k) => !hasPermission(req, k));
  if (missing.length) {
    await denied(req, missing.join('|')).catch(() => {});
    throw forbidden('Para consultar estos datos necesitas otro permiso.');
  }
}

/** Opciones de los filtros: campañas, mesas recientes y usuarios. */
exploreRouter.get('/options', async (_req, res) => {
  const [campaigns, tables, users] = await Promise.all([
    pool.query('SELECT id, name FROM signature_campaigns ORDER BY created_at DESC LIMIT 500'),
    pool.query('SELECT id, name, starts_at FROM activity_tables ORDER BY starts_at DESC LIMIT 500'),
    pool.query('SELECT id, display_name FROM users ORDER BY lower(display_name) LIMIT 2000'),
  ]);
  res.json({
    entities: EXPLORE_ENTITIES.map((key) => ({ key, filters: Object.keys(ENTITIES[key].filters) })),
    campaigns: campaigns.rows.map((r) => ({ id: r.id, name: r.name })),
    tables: tables.rows.map((r) => ({ id: r.id, name: r.name, startsAt: r.starts_at })),
    users: users.rows.map((r) => ({ id: r.id, name: r.display_name })),
  });
});

/** Resultados paginados. Con export=1 devuelve todo (hasta 5000 filas) para descargar en CSV. */
exploreRouter.get('/:entity', async (req, res) => {
  const name = z.enum(EXPLORE_ENTITIES as [string, ...string[]]).parse(req.params.entity);
  const entity = ENTITIES[name];
  await assertEntityAccess(req, entity);
  const f = querySchema.parse(req.query);
  const where = buildWhere(entity, f);
  const exporting = f.export === '1';
  const limit = exporting ? EXPORT_LIMIT : PAGE_SIZE;
  const offset = exporting ? 0 : (f.page - 1) * PAGE_SIZE;

  const select = entity.columns.map((c) => `${c.sql} AS "${c.key}"`).join(', ');
  const [rows, count] = await Promise.all([
    pool.query(
      `SELECT ${select} FROM ${entity.from} ${where.sql} ORDER BY ${entity.order} LIMIT ${limit} OFFSET ${offset}`,
      where.params,
    ),
    pool.query(`SELECT count(*)::int AS n FROM ${entity.from} ${where.sql}`, where.params),
  ]);

  if (entity.sensitive) await logSensitiveAccess(req, entity.sensitive, exporting ? 'export' : 'view');
  if (exporting) {
    await logSecurity(
      { type: 'data_exported', severity: 'warning', targetId: name, metadata: { rows: rows.rowCount, filters: { ...f, q: undefined } } },
      req,
    );
  }

  res.json({
    entity: name,
    columns: entity.columns.map(({ key, label, type = 'text' }) => ({ key, label, type })),
    rows: rows.rows,
    total: count.rows[0].n,
    page: exporting ? 1 : f.page,
    pageSize: limit,
  });
});
