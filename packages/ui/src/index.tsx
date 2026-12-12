// @carebridge/ui: shared presentational components for every portal, in the
// shadcn/ui style (plain source components styled with Tailwind, owned by
// this repo). No Radix or other runtime dependency: everything is native
// HTML elements with accessible defaults (labels, focus rings, 44 px targets).
import type { ButtonHTMLAttributes, ComponentProps, HTMLAttributes, ReactNode } from 'react';

/** Joins class names, skipping falsy values. */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BUTTON: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-fg hover:opacity-90 border border-primary',
  secondary: 'bg-surface text-fg border border-border hover:bg-surface-2',
  ghost: 'bg-transparent text-fg border border-transparent hover:bg-surface-2',
  danger: 'bg-danger text-white border border-danger hover:opacity-90',
};

export function buttonClass(variant: ButtonVariant = 'primary', block = false): string {
  return cn(
    'cb-button inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold',
    'transition disabled:cursor-not-allowed disabled:opacity-50',
    BUTTON[variant],
    block && 'w-full',
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly block?: boolean;
  readonly busy?: boolean;
}

export function Button({ variant, block, busy, className, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      aria-busy={busy || undefined}
      disabled={rest.disabled || busy}
      className={cn(buttonClass(variant, block), className)}
    >
      {busy ? <Spinner /> : null}
      {children}
    </button>
  );
}

export function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

// ---------------------------------------------------------------------------
// Surfaces and text
// ---------------------------------------------------------------------------

export function Card({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <section
      {...rest}
      className={cn('cb-card rounded-xl border border-border bg-surface p-4', className)}
    />
  );
}

export function CardTitle({ children, as = 'h2' }: { children: ReactNode; as?: 'h2' | 'h3' }) {
  const Tag = as;
  return <Tag className="text-lg font-semibold leading-tight">{children}</Tag>;
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="cb-page-heading mb-5 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="cb-page-title text-2xl font-bold tracking-tight">{title}</h1>
        {description ? <p className="mt-1 text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const TONE: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-fg border-border',
  info: 'bg-primary-soft text-fg border-primary',
  success: 'bg-success-soft text-fg border-success',
  warning: 'bg-warning-soft text-fg border-warning',
  danger: 'bg-danger-soft text-fg border-danger',
};

const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-muted',
  info: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'cb-badge inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        TONE[tone],
      )}
    >
      <span
        aria-hidden="true"
        className={cn('mr-1.5 size-2 rounded-full bg-current', TONE_TEXT[tone])}
      />
      {children}
    </span>
  );
}

export function Alert({
  tone = 'info',
  title,
  children,
  role,
}: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  role?: 'alert' | 'status';
}) {
  return (
    <div
      role={role ?? (tone === 'danger' ? 'alert' : 'status')}
      className={cn('cb-alert rounded-lg border-l-4 border p-3', TONE[tone])}
    >
      {title ? <p className="font-semibold">{title}</p> : null}
      {children ? <div className={cn(title ? 'mt-1' : '', 'text-sm')}>{children}</div> : null}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="cb-empty rounded-xl border border-dashed border-border p-6 text-center">
      <span aria-hidden="true" className="cb-empty-mark" />
      <p className="font-semibold">{title}</p>
      {children ? <div className="mt-1 text-sm text-muted">{children}</div> : null}
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-base font-semibold">{value}</dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

const CONTROL =
  'cb-control block w-full min-h-11 rounded-lg border border-border bg-surface px-3 py-2 text-base text-fg placeholder:text-muted';

export function Field({
  id,
  label,
  hint,
  error,
  required = false,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  children: ReactNode;
}) {
  const fieldLabel = (
    <label htmlFor={id} className={required ? 'font-extrabold' : 'block font-medium'}>
      {label}
    </label>
  );
  return (
    <div className="cb-field" data-component="CB-U02" data-required-marker={required || undefined}>
      {required ? (
        <div className="flex items-baseline gap-1">
          {fieldLabel}
          <span aria-hidden="true" className="text-primary" data-required-asterisk>
            *
          </span>
        </div>
      ) : (
        fieldLabel
      )}
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const describedBy = (id: string | undefined, hint?: boolean, error?: boolean) =>
  [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;

export function Input({
  hasHint,
  hasError,
  className,
  ...rest
}: ComponentProps<'input'> & { hasHint?: boolean; hasError?: boolean }) {
  return (
    <input
      {...rest}
      aria-invalid={hasError || rest['aria-invalid']}
      aria-describedby={describedBy(rest.id, hasHint, hasError) ?? rest['aria-describedby']}
      className={cn(CONTROL, hasError && 'border-danger', className)}
    />
  );
}

export function Select({ className, ...rest }: ComponentProps<'select'>) {
  return <select {...rest} className={cn(CONTROL, className)} />;
}

export function Textarea({
  hasError,
  className,
  ...rest
}: ComponentProps<'textarea'> & { hasError?: boolean }) {
  return (
    <textarea
      {...rest}
      aria-invalid={hasError || undefined}
      className={cn(CONTROL, 'min-h-24', hasError && 'border-danger', className)}
    />
  );
}

export function Checkbox({
  label,
  className,
  ...rest
}: ComponentProps<'input'> & { label: ReactNode }) {
  return (
    <label
      className="cb-check flex min-h-11 cursor-pointer items-center gap-3"
      data-component="CB-U04"
    >
      <input
        {...rest}
        type="checkbox"
        className={cn('cb-check-input size-5 shrink-0 accent-[var(--primary)]', className)}
      />
      <Checkmark />
      <span>{label}</span>
    </label>
  );
}

export function Checkmark({ completed = false }: { completed?: boolean }) {
  return (
    <span className="cb-check-box" data-complete={completed} aria-hidden="true">
      <svg width="15" height="15" viewBox="0 0 20 20">
        <path d="m4 10 4 4 8-8" pathLength="1" />
      </svg>
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('cb-skeleton', className)} />;
}

export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  return <progress className="cb-progress" aria-label={label} max={max} value={value} />;
}

// ---------------------------------------------------------------------------
// Placeholder for portals built in later phases
// ---------------------------------------------------------------------------

export interface PortalPlaceholderProps {
  /** Portal name shown as the page heading. */
  readonly portal: string;
  /** Roadmap phase in which this portal gets real screens. */
  readonly phase: number;
}

export function PortalPlaceholder({ portal, phase }: PortalPlaceholderProps) {
  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="text-2xl font-bold">{portal}</h1>
      <p className="mt-2 text-muted">
        Placeholder. Screens for this portal are built in Phase {phase}.
      </p>
    </main>
  );
}
