import { useState } from 'react';
import { useParams } from 'react-router';
import { PenLine, X } from 'lucide-react';
import { Alert, Button, Card, Checkbox, EmptyState, LoadError, Loading, PageHeader, TextField, ui } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { useQuery } from '../../lib/useQuery';
import { toolsApi, type FormField } from './api';
import { tablesApi } from '../tables/api';
import { PersonPicker, type Picked } from './PersonPicker';
import { ChoiceGrid, useAfterSave } from './shared';
import s from './tools.module.css';

/**
 * Herramienta «Firma»: la campaña es la de la mesa (se eligió al crearla) → persona (si la mesa
 * recoge contactos) → método → campos del formulario de la campaña → guardar.
 */
export function SignatureToolPage() {
  const { id = '' } = useParams();
  const done = useAfterSave(id);
  const q = useQuery(() => toolsApi.currentCampaigns(), []);
  const table = useQuery(() => tablesApi.get(id), [id]);
  const tableCampaign = table.data?.functions.find((f) => f.key === 'signatures')?.campaign ?? null;
  const campaign = q.data?.find((c) => c.id === tableCampaign?.id) ?? null;
  const canLinkPerson = table.data?.functions.some((f) => f.key === 'contacts') ?? false;
  const [person, setPerson] = useState<Picked | null>(null);
  const [pickingPerson, setPickingPerson] = useState(false);
  const [method, setMethod] = useState<'physical' | 'digital' | null>(null);
  const [data, setData] = useState<Record<string, string | boolean>>({});
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const back = { to: `/mesas/${id}`, label: 'Volver a la mesa' };

  if ((q.loading && !q.data) || (table.loading && !table.data)) return <Loading />;
  if (table.error) {
    return (
      <div className={s.page}>
        <PageHeader title="Firma" back={back} />
        <LoadError message={table.error.message} onRetry={table.reload} />
      </div>
    );
  }
  if (q.error) {
    return (
      <div className={s.page}>
        <PageHeader title="Firma" back={back} />
        {q.error.code === 'feature_disabled' ? (
          <Alert tone="info">La recogida de firmas está desactivada. Un administrador puede activarla en Administración → Ajustes.</Alert>
        ) : (
          <LoadError message={q.error.message} onRetry={q.reload} />
        )}
      </div>
    );
  }
  if (!tableCampaign || !campaign) {
    return (
      <div className={s.page}>
        <PageHeader title="Firma" back={back} />
        <EmptyState
          icon={<PenLine size={40} aria-hidden />}
          title={tableCampaign ? `La campaña «${tableCampaign.name}» no está en curso.` : 'Esta mesa no recoge firmas.'}
        />
      </div>
    );
  }

  const save = async () => {
    if (!campaign) return setError(new ApiError(400, 'x', 'Elige una campaña.'));
    if (!method) return setError(new ApiError(400, 'x', 'Indica si la firma es en papel o digital.'));
    setBusy(true);
    setError(null);
    try {
      const r = await toolsApi.addSignature(id, { campaignId: campaign.id, personId: person?.person.id ?? null, method, data });
      done(`Firma registrada en «${campaign.name}».`, () => toolsApi.undoSignature(r.id));
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'x', 'Algo ha fallado.'));
      setBusy(false);
    }
  };

  let step = 1;
  return (
    <div className={s.page}>
      <PageHeader title="Firma" back={back} />

      <p className={ui.muted}>
        Campaña: <strong>{campaign.name}</strong>
      </p>

      {canLinkPerson && (
      <Card className={s.section}>
        <h2>
          <span className={s.stepNumber}>{step++}</span>Persona <span className={ui.muted}>(opcional)</span>
        </h2>
        {person ? (
          <div className={s.selected}>
            <strong>{person.person.name}</strong>
            <Button variant="ghost" icon={<X size={18} aria-hidden />} onClick={() => setPerson(null)}>
              Quitar
            </Button>
          </div>
        ) : pickingPerson ? (
          <PersonPicker tableId={id} onPicked={(p) => { setPerson(p); setPickingPerson(false); }} />
        ) : (
          <Button variant="secondary" onClick={() => setPickingPerson(true)}>
            Vincular a una persona
          </Button>
        )}
      </Card>
      )}

      <Card className={s.section}>
        <h2>
          <span className={s.stepNumber}>{step++}</span>Cómo se firma
        </h2>
        <ChoiceGrid
          label="Método de recogida"
          value={method}
          onChange={setMethod}
          options={[
            { value: 'physical', label: 'En papel', hint: 'La hoja se guarda aparte' },
            { value: 'digital', label: 'Digital', hint: 'Se rellena aquí' },
          ]}
        />
      </Card>

      {campaign && campaign.formSchema.length > 0 && (
        <Card className={s.section}>
          <h2>
            <span className={s.stepNumber}>{step++}</span>Datos de la campaña
          </h2>
          <Alert tone="info">Nunca escribas el DNI completo ni hagas fotos de documentos.</Alert>
          {campaign.formSchema.map((f) => (
            <DynamicField
              key={f.key}
              field={f}
              value={data[f.key]}
              error={error?.fields[`data.${f.key}`]}
              onChange={(v) => setData({ ...data, [f.key]: v })}
            />
          ))}
        </Card>
      )}

      {error && !Object.keys(error.fields).length && <Alert tone="error">{error.message}</Alert>}
      {error && Object.keys(error.fields).length > 0 && <Alert tone="error">Revisa los campos marcados en rojo.</Alert>}
      <Button size="large" block onClick={save} loading={busy}>
        Guardar firma
      </Button>
    </div>
  );
}

function DynamicField({
  field,
  value,
  error,
  onChange,
}: {
  field: FormField;
  value: string | boolean | undefined;
  error?: string;
  onChange: (v: string | boolean) => void;
}) {
  if (field.type === 'checkbox') {
    return (
      <div>
        <Checkbox label={field.label} checked={value === true} onChange={(e) => onChange(e.target.checked)} />
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    );
  }
  return (
    <TextField
      label={field.label}
      optional={!field.required}
      type={field.type === 'date' ? 'date' : 'text'}
      inputMode={field.type === 'number' ? 'decimal' : undefined}
      value={typeof value === 'string' ? value : ''}
      onChange={(e) => onChange(e.target.value)}
      error={error}
      autoComplete="off"
    />
  );
}
