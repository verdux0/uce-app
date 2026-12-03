import { useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, Download, Search } from 'lucide-react';
import { useToast } from '../../components/Toast';
import { Alert, Button, Card, EmptyState, LoadError, Loading, PageHeader, TextField, ToggleChip, ui } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { formatDateTime } from '../../lib/dates';
import { formatEuros } from '../../lib/money';
import { useQuery } from '../../lib/useQuery';
import { exploreApi, type ExploreEntity, type ExploreQuery, type ExploreResult } from './api';
import s from './admin.module.css';

const ENTITY_LABEL: Record<ExploreEntity, string> = {
  signatures: 'Firmas',
  contacts: 'Contactos',
  sales: 'Ventas',
  tables: 'Mesas',
  campaigns: 'Campañas',
  events: 'Eventos',
};
const SENSITIVE: ExploreEntity[] = ['signatures', 'contacts'];
const emptyFilters = { q: '', from: '', to: '', campaignId: '', tableId: '', userId: '' };

type Column = ExploreResult['columns'][number];
function show(col: Column, v: string | number | null) {
  if (v === null || v === '') return '—';
  if (col.type === 'datetime') return formatDateTime(String(v));
  if (col.type === 'date') return String(v).split('-').reverse().join('/');
  if (col.type === 'money') return formatEuros(Number(v));
  return String(v);
}

/** CSV para Excel en español: separador «;», BOM UTF-8 y sin fórmulas (evita inyección en la hoja). */
function toCsv(r: ExploreResult) {
  const cell = (text: string) => {
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const lines = [r.columns.map((c) => cell(c.label)).join(';')];
  for (const row of r.rows) lines.push(r.columns.map((c) => cell(row[c.key] === null ? '' : show(c, row[c.key]))).join(';'));
  return '﻿' + lines.join('\r\n');
}

/**
 * Panel de datos (solo administración): buscador de texto libre y filtros por entidad, fechas,
 * campaña, mesa y usuario. Resultados paginados y exportables a CSV.
 */
export function DataExplorerPage() {
  const toast = useToast();
  const options = useQuery(() => exploreApi.options(), []);
  const [entity, setEntity] = useState<ExploreEntity>('signatures');
  const [draft, setDraft] = useState(emptyFilters);
  const [applied, setApplied] = useState<ExploreQuery>({});
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const result = useQuery(() => exploreApi.query(entity, { ...applied, page }), [entity, applied, page]);

  const allowed = options.data?.entities.find((e) => e.key === entity)?.filters ?? [];
  const set = (k: keyof typeof emptyFilters, v: string) => setDraft((d) => ({ ...d, [k]: v }));
  const apply = (e?: FormEvent) => {
    e?.preventDefault();
    // Solo se envían los filtros que admite la entidad.
    setApplied({
      q: draft.q.trim() || undefined,
      from: draft.from || undefined,
      to: draft.to || undefined,
      campaignId: allowed.includes('campaignId') ? draft.campaignId || undefined : undefined,
      tableId: allowed.includes('tableId') ? draft.tableId || undefined : undefined,
      userId: allowed.includes('userId') ? draft.userId || undefined : undefined,
    });
    setPage(1);
  };
  const clear = () => {
    setDraft(emptyFilters);
    setApplied({});
    setPage(1);
  };

  const download = async () => {
    setExporting(true);
    try {
      const all = await exploreApi.exportAll(entity, applied);
      const url = URL.createObjectURL(new Blob([toCsv(all)], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `uce-${entity}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      if (all.total > all.rows.length) toast({ message: `Exportadas ${all.rows.length} de ${all.total} filas (máximo).` });
    } catch (e) {
      toast({ tone: 'error', message: e instanceof ApiError ? e.message : 'No se ha podido exportar.' });
    } finally {
      setExporting(false);
    }
  };

  const r = result.data;
  const pages = r ? Math.max(1, Math.ceil(r.total / r.pageSize)) : 1;

  return (
    <div className={ui.stack}>
      <PageHeader title="Consultar datos" back={{ to: '/admin', label: 'Administración' }} />

      <div className={ui.row} role="group" aria-label="Qué consultar">
        {(Object.keys(ENTITY_LABEL) as ExploreEntity[]).map((k) => (
          <ToggleChip
            key={k}
            pressed={entity === k}
            onChange={() => {
              setEntity(k);
              setPage(1);
            }}
          >
            {ENTITY_LABEL[k]}
          </ToggleChip>
        ))}
      </div>
      {SENSITIVE.includes(entity) && (
        <Alert tone="info">Son datos personales: cada consulta y cada exportación quedan registradas.</Alert>
      )}

      <Card>
        <form className={s.exploreForm} onSubmit={apply} role="search">
          <div className={s.exploreSearch}>
            <TextField label="Buscar" optional type="search" value={draft.q} onChange={(e) => set('q', e.target.value)} />
          </div>
          <TextField label="Desde" optional type="date" value={draft.from} onChange={(e) => set('from', e.target.value)} />
          <TextField label="Hasta" optional type="date" value={draft.to} onChange={(e) => set('to', e.target.value)} />
          <FilterSelect
            label="Campaña"
            disabled={!allowed.includes('campaignId')}
            value={draft.campaignId}
            onChange={(v) => set('campaignId', v)}
            options={options.data?.campaigns.map((c) => ({ value: c.id, label: c.name })) ?? []}
          />
          <FilterSelect
            label="Mesa"
            disabled={!allowed.includes('tableId')}
            value={draft.tableId}
            onChange={(v) => set('tableId', v)}
            options={
              options.data?.tables.map((t) => ({ value: t.id, label: `${t.name} · ${formatDateTime(t.startsAt)}` })) ?? []
            }
          />
          <FilterSelect
            label="Usuario"
            disabled={!allowed.includes('userId')}
            value={draft.userId}
            onChange={(v) => set('userId', v)}
            options={options.data?.users.map((u) => ({ value: u.id, label: u.name })) ?? []}
            allLabel="Todos"
          />
          <div className={s.exploreActions}>
            <Button type="submit" icon={<Search size={20} aria-hidden />}>
              Buscar
            </Button>
            <Button variant="ghost" onClick={clear}>
              Limpiar
            </Button>
          </div>
        </form>
      </Card>

      {result.loading && !r ? (
        <Loading />
      ) : result.error ? (
        <LoadError message={result.error.message} onRetry={result.reload} />
      ) : !r || r.total === 0 ? (
        <EmptyState icon={<Search size={36} aria-hidden />} title="No hay resultados con estos filtros." />
      ) : (
        <>
          <div className={s.exploreHeader}>
            <p>
              <strong>{r.total}</strong> {r.total === 1 ? 'resultado' : 'resultados'} · página {r.page} de {pages}
            </p>
            <Button variant="secondary" icon={<Download size={20} aria-hidden />} onClick={download} loading={exporting}>
              Exportar CSV
            </Button>
          </div>

          {/* Escritorio: tabla con desplazamiento horizontal. Móvil: una tarjeta por fila. */}
          <div className={s.tableWrap}>
            <table className={s.dataTable}>
              <thead>
                <tr>
                  {r.columns.map((c) => (
                    <th key={c.key} scope="col" className={c.type === 'money' || c.type === 'number' ? s.num : undefined}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.rows.map((row, i) => (
                  <tr key={i}>
                    {r.columns.map((c) => (
                      <td key={c.key} className={c.type === 'money' || c.type === 'number' ? s.num : undefined}>
                        {show(c, row[c.key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className={`${ui.list} ${s.rowCards}`}>
            {r.rows.map((row, i) => (
              <li key={i}>
                <Card>
                  <dl className={s.dataList}>
                    {r.columns.map((c) => (
                      <RowField key={c.key} label={c.label} value={show(c, row[c.key])} />
                    ))}
                  </dl>
                </Card>
              </li>
            ))}
          </ul>

          <nav className={s.pager} aria-label="Páginas">
            <Button variant="secondary" icon={<ChevronLeft size={20} aria-hidden />} disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Anterior
            </Button>
            <span>
              {r.page} / {pages}
            </span>
            <Button variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Siguiente <ChevronRight size={20} aria-hidden />
            </Button>
          </nav>
        </>
      )}
    </div>
  );
}

function RowField({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  disabled,
  allLabel = 'Todas',
}: {
  allLabel?: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
}) {
  return (
    <label className={ui.stack}>
      <strong>
        {label} {disabled && <span className={ui.muted}>(no aplica)</span>}
      </strong>
      <select className={ui.input} value={disabled ? '' : value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
