import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { Minus, Plus } from 'lucide-react';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import s from './tools.module.css';

/**
 * Tras guardar un registro: vuelve a la mesa y muestra la confirmación con «Deshacer».
 * Así cada registro se hace en pocos toques y siempre se puede corregir el último.
 */
export function useAfterSave(tableId: string) {
  const navigate = useNavigate();
  const toast = useToast();
  return useCallback(
    (message: string, undo?: () => Promise<unknown>) => {
      navigate(`/mesas/${tableId}`, { replace: true });
      toast({
        message,
        action: undo && {
          label: 'Deshacer',
          onClick: () =>
            undo()
              .then(() => {
                toast({ message: 'Registro deshecho.' });
                navigate(`/mesas/${tableId}`, { replace: true, state: { refresh: Date.now() } });
              })
              .catch((e) => toast({ tone: 'error', message: e instanceof ApiError ? e.message : 'No se ha podido deshacer.' })),
        },
      });
    },
    [navigate, tableId, toast],
  );
}

/** Selector de cantidad con botones grandes − / +. */
export function Stepper({
  value,
  onChange,
  min = 0,
  max = 100000,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  label: string;
}) {
  const set = (n: number) => onChange(Math.max(min, Math.min(max, Number.isFinite(n) ? n : min)));
  return (
    <div className={s.stepper} role="group" aria-label={label}>
      <button type="button" className={s.stepButton} onClick={() => set(value - 1)} disabled={value <= min} aria-label={`Quitar uno: ${label}`}>
        <Minus size={22} aria-hidden />
      </button>
      <input
        className={s.stepValue}
        type="number"
        inputMode="numeric"
        value={value}
        min={min}
        max={max}
        aria-label={`Cantidad: ${label}`}
        onChange={(e) => set(parseInt(e.target.value, 10))}
        onFocus={(e) => e.target.select()}
      />
      <button type="button" className={s.stepButton} onClick={() => set(value + 1)} disabled={value >= max} aria-label={`Añadir uno: ${label}`}>
        <Plus size={22} aria-hidden />
      </button>
    </div>
  );
}

/** Botones de opción grandes (radio accesible). */
export function ChoiceGrid<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string; hint?: string }[];
  value: T | null;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className={s.choiceGrid} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={`${s.choice} ${value === o.value ? s.choiceOn : ''}`}
          onClick={() => onChange(o.value)}
        >
          <strong>{o.label}</strong>
          {o.hint && <span className={s.choiceHint}>{o.hint}</span>}
        </button>
      ))}
    </div>
  );
}
