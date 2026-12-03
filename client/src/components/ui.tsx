import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { Link, NavLink } from 'react-router';
import { ArrowLeft, ChevronDown, CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { usePersistentState } from '../lib/usePersistentState';
import s from './ui.module.css';

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ');

/* ---------- Botón ---------- */
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
interface ButtonStyle {
  variant?: Variant;
  size?: 'normal' | 'large';
  block?: boolean;
  icon?: ReactNode;
}
const buttonClass = ({ variant = 'primary', size = 'normal', block }: ButtonStyle) =>
  cx(s.button, s[variant], size === 'large' && s.large, block && s.block);

export function Button({
  variant,
  size,
  block,
  icon,
  loading,
  children,
  type = 'button',
  ...rest
}: ButtonStyle & ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button
      type={type}
      className={buttonClass({ variant, size, block })}
      disabled={rest.disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className={s.spinner} aria-hidden /> : icon}
      {children}
    </button>
  );
}

export function ButtonLink({ to, variant, size, block, icon, children }: ButtonStyle & { to: string; children: ReactNode }) {
  return (
    <Link to={to} className={buttonClass({ variant, size, block })}>
      {icon}
      {children}
    </Link>
  );
}

/* ---------- Tarjeta ---------- */
export function Card({ children, to, className }: { children: ReactNode; to?: string; className?: string }) {
  if (to) {
    return (
      <Link to={to} className={cx(s.card, s.cardLink, className)}>
        {children}
      </Link>
    );
  }
  return <div className={cx(s.card, className)}>{children}</div>;
}

/* ---------- Tarjeta plegable ---------- */
/**
 * Tarjeta que se puede plegar y desplegar tocando su cabecera. Recuerda su estado en este
 * dispositivo con la clave `id` (la misma para todas las mesas: es una preferencia de la persona).
 * Es un <details> nativo: accesible con teclado y lector de pantalla sin código extra.
 */
export function Collapsible({
  id,
  title,
  icon,
  children,
  defaultOpen = true,
  className,
}: {
  id: string;
  title: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = usePersistentState(`uce.card.${id}`, defaultOpen);
  return (
    <details className={cx(s.card, s.collapsible, className)} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={s.collapsibleSummary}>
        {icon}
        <span className={s.collapsibleTitle}>{title}</span>
        <span className={s.collapsibleHint}>{open ? 'Ocultar' : 'Mostrar'}</span>
        <ChevronDown size={22} aria-hidden className={s.chevron} />
      </summary>
      <div className={s.collapsibleBody}>{children}</div>
    </details>
  );
}

/* ---------- Botón interruptor (filtros) ---------- */
/** Activado: rojo con texto blanco. Desactivado: blanco con borde. El estado también va en aria-pressed. */
export function ToggleChip({
  pressed,
  onChange,
  icon,
  children,
}: {
  pressed: boolean;
  onChange: (pressed: boolean) => void;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <button type="button" className={cx(s.chip, pressed && s.chipOn)} aria-pressed={pressed} onClick={() => onChange(!pressed)}>
      {icon}
      {children}
    </button>
  );
}

/* ---------- Campos ---------- */
interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  optional?: boolean;
}

function FieldShell({ id, label, hint, error, optional, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className={s.field}>
      <label htmlFor={id} className={s.label}>
        {label} {optional && <span className={s.optional}>(opcional)</span>}
      </label>
      {hint && (
        <span id={`${id}-hint`} className={s.hint}>
          {hint}
        </span>
      )}
      {children}
      {error && (
        <span id={`${id}-error`} className={s.fieldError}>
          <CircleAlert size={18} aria-hidden /> {error}
        </span>
      )}
    </div>
  );
}

const describedBy = (id: string, hint?: string, error?: string) =>
  [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;

export function TextField({ label, hint, error, optional, ...input }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} optional={optional}>
      <input
        id={id}
        className={cx(s.input, error && s.inputInvalid)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        aria-required={!optional || undefined}
        {...input}
      />
    </FieldShell>
  );
}

export function TextArea({ label, hint, error, optional, ...input }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} optional={optional}>
      <textarea
        id={id}
        className={cx(s.input, error && s.inputInvalid)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        aria-required={!optional || undefined}
        {...input}
      />
    </FieldShell>
  );
}

export function Checkbox({ label, hint, ...input }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={s.checkbox}>
      <input type="checkbox" {...input} />
      <span>
        {label}
        {hint && (
          <>
            <br />
            <span className={s.hint}>{hint}</span>
          </>
        )}
      </span>
    </label>
  );
}

/* ---------- Aviso ---------- */
type Tone = 'info' | 'success' | 'error' | 'warning';
const toneIcon = { info: Info, success: CircleCheck, error: CircleAlert, warning: TriangleAlert };

export function Alert({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  const Icon = toneIcon[tone];
  return (
    <div className={cx(s.alert, s[`alert-${tone}`])} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon size={22} aria-hidden />
      <div>{children}</div>
    </div>
  );
}

/* ---------- Etiqueta ---------- */
export function Badge({
  tone = 'neutral',
  icon,
  children,
}: {
  tone?: 'active' | 'upcoming' | 'finished' | 'accent' | 'neutral';
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <span className={cx(s.badge, s[`badge-${tone}`])}>
      {icon}
      {children}
    </span>
  );
}

/* ---------- Cabecera de página ---------- */
export function PageHeader({
  title,
  back,
  actions,
  subtitle,
}: {
  title: string;
  back?: { to: string; label: string };
  actions?: ReactNode;
  subtitle?: ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} · UCE App`;
  }, [title]);
  return (
    <header>
      {back && (
        <Link to={back.to} className={s.backLink}>
          <ArrowLeft size={20} aria-hidden /> {back.label}
        </Link>
      )}
      <div className={s.pageHeader}>
        <div>
          <h1>{title}</h1>
          {subtitle && <p className={s.muted}>{subtitle}</p>}
        </div>
        {actions && <div className={s.row}>{actions}</div>}
      </div>
    </header>
  );
}

/* ---------- Carga, error y vacío ---------- */
export function Loading({ label = 'Cargando…' }: { label?: string }) {
  return (
    <div className={s.center} role="status">
      <span className={s.spinner} aria-hidden />
      {label}
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className={s.center}>
      {icon}
      <p>
        <strong>{title}</strong>
      </p>
      {children}
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className={s.stack}>
      <Alert tone="error">{message}</Alert>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          Volver a intentarlo
        </Button>
      )}
    </div>
  );
}

/* ---------- Pestañas (enlaces) ---------- */
export function Tabs({ items }: { items: { to: string; label: string; end?: boolean }[] }) {
  return (
    <nav className={s.tabs} aria-label="Filtro">
      {items.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => cx(s.tab, isActive && s.tabActive)}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}

/* ---------- Diálogo de confirmación ---------- */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  danger,
  loading,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={s.dialog} onCancel={onCancel} aria-labelledby={titleId}>
      <h2 id={titleId}>{title}</h2>
      {children && <div className={s.stack}>{children}</div>}
      <div className={s.dialogActions}>
        <Button variant="secondary" onClick={onCancel}>
          Cancelar
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}

export const ui = s;
