import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import s from './ui.module.css';

interface ToastOptions {
  message: string;
  tone?: 'success' | 'error';
  /** Acción opcional, normalmente «Deshacer». */
  action?: { label: string; onClick: () => void };
}
interface ToastItem extends ToastOptions {
  id: number;
}

const ToastContext = createContext<(t: ToastOptions) => void>(() => {});
export const useToast = () => useContext(ToastContext);

/** Avisos flotantes con confirmación visible y opción de deshacer. Se anuncian a lectores de pantalla. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((all) => all.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (t: ToastOptions) => {
      const id = nextId.current++;
      setItems((all) => [...all.slice(-2), { ...t, id }]);
      // Con acción («Deshacer») se deja más tiempo para pulsarla.
      setTimeout(() => dismiss(id), t.action ? 8000 : 4000);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className={s.toastRegion} aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={s.toast}>
            {t.tone === 'error' ? <CircleAlert size={22} aria-hidden /> : <CircleCheck size={22} aria-hidden />}
            <p>{t.message}</p>
            {t.action && (
              <button
                type="button"
                className={s.toastAction}
                onClick={() => {
                  dismiss(t.id);
                  t.action!.onClick();
                }}
              >
                {t.action.label}
              </button>
            )}
            <button type="button" className={s.toastClose} onClick={() => dismiss(t.id)} aria-label="Cerrar aviso">
              <X size={20} aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
