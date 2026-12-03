import { useParams } from 'react-router';
import { PageHeader } from '../../components/ui';
import { toolsApi } from './api';
import { PersonPicker } from './PersonPicker';
import { useAfterSave } from './shared';
import s from './tools.module.css';

/** Herramienta «Persona»: buscar o crear y registrar en la mesa. */
export function PersonToolPage() {
  const { id = '' } = useParams();
  const done = useAfterSave(id);

  return (
    <div className={s.page}>
      <PageHeader title="Contacto" back={{ to: `/mesas/${id}`, label: 'Volver a la mesa' }} />
      <PersonPicker
        tableId={id}
        onPicked={({ person, recordId, alreadyRegistered }) =>
          alreadyRegistered
            ? done(`${person.name} ya estaba registrada en esta mesa.`)
            : done(`${person.name} registrada en la mesa.`, recordId ? () => toolsApi.undoPerson(recordId) : undefined)
        }
      />
    </div>
  );
}
