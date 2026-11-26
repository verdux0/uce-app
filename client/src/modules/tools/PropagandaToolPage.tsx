import { useState } from 'react';
import { useParams } from 'react-router';
import { Alert, Button, Card, PageHeader } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { MATERIAL_LABEL, toolsApi, type MaterialType } from './api';
import { ChoiceGrid, Stepper, useAfterSave } from './shared';
import s from './tools.module.css';

/** Herramienta «Propaganda»: material → cantidad → guardar. Sin identificar a quién se entrega. */
export function PropagandaToolPage() {
  const { id = '' } = useParams();
  const done = useAfterSave(id);
  const [material, setMaterial] = useState<MaterialType | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!material) return setError('Elige qué material has repartido.');
    setBusy(true);
    try {
      const r = await toolsApi.addPropaganda(id, { materialType: material, quantity });
      done(`${quantity} × ${MATERIAL_LABEL[material].toLowerCase()} registrado.`, () => toolsApi.undoPropaganda(r.id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Algo ha fallado.');
      setBusy(false);
    }
  };

  return (
    <div className={s.page}>
      <PageHeader title="Propaganda" back={{ to: `/mesas/${id}`, label: 'Volver a la mesa' }} />
      <Card className={s.section}>
        <h2>
          <span className={s.stepNumber}>1</span>Material
        </h2>
        <ChoiceGrid
          label="Material"
          value={material}
          onChange={(m) => {
            setMaterial(m);
            setError(null);
          }}
          options={(Object.keys(MATERIAL_LABEL) as MaterialType[]).map((k) => ({ value: k, label: MATERIAL_LABEL[k] }))}
        />
      </Card>
      <Card className={s.section}>
        <h2>
          <span className={s.stepNumber}>2</span>Cantidad
        </h2>
        <Stepper label="unidades repartidas" value={quantity} onChange={setQuantity} min={1} />
      </Card>
      {error && <Alert tone="error">{error}</Alert>}
      <Button size="large" block onClick={save} loading={busy}>
        Guardar
      </Button>
    </div>
  );
}
