import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Plus } from 'lucide-react';
import { useToast } from '../../components/Toast';
import { Alert, Badge, Button, ButtonLink, Card, Checkbox, ConfirmDialog, EmptyState, LoadError, Loading, PageHeader, TextArea, TextField, ui } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { centsToInput, formatEuros, parseEuros } from '../../lib/money';
import { useForm } from '../../lib/useForm';
import { useQuery } from '../../lib/useQuery';
import { CATEGORY_LABEL, toolsApi, type ProductCategory } from '../tools/api';
import { phase3Api } from './api';
import s from './admin.module.css';

export function CatalogPage() {
  const q = useQuery(() => phase3Api.products(), []);
  return (
    <div className={ui.stack}>
      <PageHeader title="Catálogo" back={{ to: '/admin', label: 'Administración' }} />
      <ButtonLink to="/admin/catalogo/nuevo" icon={<Plus size={20} aria-hidden />}>
        Nuevo producto
      </ButtonLink>
      {q.loading && !q.data ? (
        <Loading />
      ) : q.error ? (
        <LoadError message={q.error.message} onRetry={q.reload} />
      ) : q.data?.length ? (
        <ul className={ui.list}>
          {q.data.map((p) => (
            <li key={p.id}>
              <Card to={`/admin/catalogo/${p.id}`}>
                <div className={s.userRow}>
                  <strong>{p.name}</strong>
                  <strong>{formatEuros(p.priceCents)}</strong>
                </div>
                <div className={ui.row}>
                  <span className={ui.muted}>
                    {CATEGORY_LABEL[p.category]}
                    {p.subcategory && ` · ${p.subcategory}`}
                  </span>
                  {!p.active && <Badge tone="finished">Inactivo</Badge>}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="El catálogo está vacío." />
      )}
    </div>
  );
}

export function ProductEditPage() {
  const { id = 'nuevo' } = useParams();
  const isNew = id === 'nuevo';
  const navigate = useNavigate();
  const toast = useToast();
  const q = useQuery(() => phase3Api.products(), []);
  const existing = q.data?.find((p) => p.id === id);
  const form = useForm({ name: '', category: '' as ProductCategory | '', subcategory: '', description: '', price: '', active: true });

  useEffect(() => {
    if (!existing) return;
    form.setValues({
      name: existing.name,
      category: existing.category,
      subcategory: existing.subcategory,
      description: existing.description,
      price: centsToInput(existing.priceCents),
      active: existing.active,
    });
  }, [existing?.id]);

  if (q.loading && !q.data) return <Loading />;
  if (!isNew && !existing) return <LoadError message="Este producto no existe." />;

  const save = form.submit(async (v) => {
    const priceCents = parseEuros(v.price);
    if (priceCents === null) {
      throw new ApiError(400, 'validation', 'Revisa los campos marcados.', { priceCents: 'Escribe el precio, por ejemplo 1,50.' });
    }
    const body = { name: v.name, category: v.category as ProductCategory, subcategory: v.subcategory, description: v.description, priceCents, active: v.active };
    if (isNew) await phase3Api.createProduct(body);
    else await phase3Api.updateProduct(id, body);
    toast({ message: isNew ? 'Producto creado.' : 'Producto guardado. Las ventas pasadas no cambian.' });
    navigate('/admin/catalogo');
  });

  const priceInvalid = form.values.price !== '' && parseEuros(form.values.price) === null;

  return (
    <div className={ui.stack}>
      <PageHeader title={isNew ? 'Nuevo producto' : existing!.name} back={{ to: '/admin/catalogo', label: 'Catálogo' }} />
      <Card>
        <form className={ui.stack} onSubmit={save} noValidate>
          {form.error && !Object.keys(form.error.fields).length && <Alert tone="error">{form.error.message}</Alert>}
          <TextField label="Nombre" {...form.field('name')} />
          <label className={ui.stack}>
            <strong>Categoría</strong>
            <select className={ui.input} value={form.values.category} onChange={(e) => form.set('category', e.target.value as ProductCategory)}>
              <option value="">Elige una categoría</option>
              {Object.entries(CATEGORY_LABEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            {form.error?.fields.category && <Alert tone="error">{form.error.fields.category}</Alert>}
          </label>
          <TextField label="Subcategoría" optional hint="Ej.: periódicos, revistas, pegatinas, chapas…" {...form.field('subcategory')} />
          <TextField
            label="Precio (€)"
            inputMode="decimal"
            placeholder="1,50"
            {...form.field('price')}
            error={priceInvalid ? 'Escribe un precio válido, por ejemplo 1,50.' : form.error?.fields.priceCents}
          />
          <TextArea label="Descripción" optional {...form.field('description')} />
          <Checkbox label="A la venta (activo)" checked={form.values.active} onChange={(e) => form.set('active', e.target.checked)} />
          <Button type="submit" size="large" block loading={form.submitting} disabled={priceInvalid}>
            {isNew ? 'Crear producto' : 'Guardar producto'}
          </Button>
        </form>
      </Card>
    </div>
  );
}

/** Interruptores de función (D-013). Cada cambio queda en el registro de seguridad como crítico. */
export function SettingsPage() {
  const toast = useToast();
  const q = useQuery(() => toolsApi.flags(), []);
  const [pending, setPending] = useState<{ key: string; enabled: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const FLAGS = [
    { key: 'signatures_enabled', label: 'Recogida de firmas', hint: 'Herramienta «Firma» en las mesas y la sección Firmas.' },
    { key: 'affiliation_enabled', label: 'Afiliación', hint: 'Todavía sin funciones: se usará más adelante.' },
  ] as const;

  const apply = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await phase3Api.setFlag(pending.key, pending.enabled);
      toast({ message: pending.enabled ? 'Función activada.' : 'Función desactivada.' });
      q.reload();
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  return (
    <div className={ui.stack}>
      <PageHeader title="Ajustes" back={{ to: '/admin', label: 'Administración' }} />
      {q.loading && !q.data ? (
        <Loading />
      ) : q.error ? (
        <LoadError message={q.error.message} onRetry={q.reload} />
      ) : (
        FLAGS.map((f) => {
          const on = q.data![f.key];
          return (
            <Card key={f.key}>
              <div className={s.userRow}>
                <div>
                  <strong>{f.label}</strong>
                  <br />
                  <span className={ui.muted}>{f.hint}</span>
                </div>
                <Badge tone={on ? 'active' : 'finished'}>{on ? 'Activada' : 'Desactivada'}</Badge>
              </div>
              <Button variant={on ? 'danger' : 'secondary'} onClick={() => setPending({ key: f.key, enabled: !on })}>
                {on ? 'Desactivar' : 'Activar'}
              </Button>
            </Card>
          );
        })
      )}
      <ConfirmDialog
        open={pending !== null}
        title={pending?.enabled ? '¿Activar esta función?' : '¿Desactivar esta función?'}
        confirmLabel={pending?.enabled ? 'Sí, activar' : 'Sí, desactivar'}
        danger={!pending?.enabled}
        loading={busy}
        onCancel={() => setPending(null)}
        onConfirm={apply}
      >
        <p>El cambio se aplica a toda la app al momento y queda en el registro de seguridad.</p>
      </ConfirmDialog>
    </div>
  );
}
