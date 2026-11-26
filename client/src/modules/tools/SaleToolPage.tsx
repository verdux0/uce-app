import { useState } from 'react';
import { useParams } from 'react-router';
import { ShoppingCart } from 'lucide-react';
import { Alert, Button, Card, EmptyState, LoadError, Loading, PageHeader, TextField, ui } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { centsToInput, formatEuros, parseEuros } from '../../lib/money';
import { useQuery } from '../../lib/useQuery';
import { CATEGORY_LABEL, toolsApi, type Product, type ProductCategory } from './api';
import { Stepper, useAfterSave } from './shared';
import s from './tools.module.css';

/** Herramienta «Venta»: tocar productos, ajustar cantidades, total calculado (editable), guardar. */
export function SaleToolPage() {
  const { id = '' } = useParams();
  const done = useAfterSave(id);
  const products = useQuery(() => toolsApi.products(), []);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [editingTotal, setEditingTotal] = useState(false);
  const [totalText, setTotalText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const list = products.data ?? [];
  const computed = list.reduce((sum, p) => sum + p.priceCents * (qty[p.id] ?? 0), 0);
  const units = Object.values(qty).reduce((a, b) => a + b, 0);
  const custom = editingTotal ? parseEuros(totalText) : null;

  const save = async () => {
    const items = Object.entries(qty)
      .filter(([, n]) => n > 0)
      .map(([productId, quantity]) => ({ productId, quantity }));
    if (!items.length) return setError('Añade al menos un producto.');
    if (editingTotal && custom === null) return setError('Escribe un total válido, por ejemplo 12,50.');
    setBusy(true);
    try {
      const r = await toolsApi.addSale(id, { items, totalCents: editingTotal ? custom : null });
      done(`Venta de ${formatEuros(custom ?? computed)} registrada.`, () => toolsApi.undoSale(r.id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Algo ha fallado.');
      setBusy(false);
    }
  };

  // Orden del prompt maestro: Publicaciones, Souvenirs, Packs electorales.
  const byCategory = new Map<ProductCategory, Product[]>();
  for (const cat of Object.keys(CATEGORY_LABEL) as ProductCategory[]) {
    const items = list.filter((p) => p.category === cat);
    if (items.length) byCategory.set(cat, items);
  }

  return (
    <div className={s.page}>
      <PageHeader title="Venta" back={{ to: `/mesas/${id}`, label: 'Volver a la mesa' }} subtitle="Comprador anónimo." />
      {products.loading && !products.data ? (
        <Loading />
      ) : products.error ? (
        <LoadError message={products.error.message} onRetry={products.reload} />
      ) : list.length === 0 ? (
        <EmptyState icon={<ShoppingCart size={40} aria-hidden />} title="El catálogo está vacío.">
          <p>Un administrador tiene que añadir productos en Administración → Catálogo.</p>
        </EmptyState>
      ) : (
        <>
          {[...byCategory].map(([cat, items]) => (
            <Card key={cat}>
              <h2>{CATEGORY_LABEL[cat]}</h2>
              {items.map((p) => (
                <div key={p.id} className={s.productRow}>
                  <div className={s.productName}>
                    <strong>{p.name}</strong>
                    <br />
                    <span className={ui.muted}>
                      {formatEuros(p.priceCents)}
                      {p.subcategory && ` · ${p.subcategory}`}
                    </span>
                  </div>
                  <Stepper label={p.name} value={qty[p.id] ?? 0} onChange={(n) => setQty({ ...qty, [p.id]: n })} max={1000} />
                </div>
              ))}
            </Card>
          ))}

          <div className={s.totalBar}>
            {editingTotal ? (
              <TextField
                label="Total cobrado (€)"
                inputMode="decimal"
                value={totalText}
                onChange={(e) => setTotalText(e.target.value)}
                hint={`Calculado: ${formatEuros(computed)}`}
                autoFocus
              />
            ) : (
              <p className={s.totalLine}>
                <span>
                  Total · {units} {units === 1 ? 'unidad' : 'unidades'}
                </span>
                <strong>{formatEuros(computed)}</strong>
              </p>
            )}
            <button
              type="button"
              className={s.linkButton}
              onClick={() => {
                setEditingTotal(!editingTotal);
                setTotalText(centsToInput(computed));
              }}
            >
              {editingTotal ? 'Usar el total calculado' : 'Cambiar el total'}
            </button>
            {error && <Alert tone="error">{error}</Alert>}
            <Button size="large" block onClick={save} loading={busy} disabled={units === 0}>
              Guardar venta
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
