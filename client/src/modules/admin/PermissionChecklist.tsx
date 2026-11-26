import { Checkbox } from '../../components/ui';
import type { Permission } from './api';
import s from './admin.module.css';

const GROUPS: Record<string, string> = {
  users: 'Usuarios',
  tables: 'Mesas',
  people: 'Personas',
  signatures: 'Firmas',
  sales: 'Ventas',
  events: 'Eventos',
  documents: 'Biblioteca',
  security: 'Seguridad',
};

/** Lista de permisos agrupada por módulo, con casillas. */
export function PermissionChecklist({
  permissions,
  selected,
  onChange,
  disabled,
}: {
  permissions: Permission[];
  selected: string[];
  onChange: (keys: string[]) => void;
  disabled?: boolean;
}) {
  const groups = new Map<string, Permission[]>();
  for (const p of permissions) {
    const g = p.key.split('.')[0];
    groups.set(g, [...(groups.get(g) ?? []), p]);
  }
  const toggle = (key: string, on: boolean) =>
    onChange(on ? [...selected, key] : selected.filter((k) => k !== key));

  return (
    <>
      {[...groups].map(([g, perms]) => (
        <fieldset key={g} className={s.group} disabled={disabled}>
          <legend>{GROUPS[g] ?? g}</legend>
          {perms.map((p) => (
            <Checkbox
              key={p.key}
              label={p.description}
              hint={p.key}
              checked={selected.includes(p.key)}
              onChange={(e) => toggle(p.key, e.target.checked)}
            />
          ))}
        </fieldset>
      ))}
    </>
  );
}
