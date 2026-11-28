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
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-base font-semibold',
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
      className={cn('rounded-xl border border-border bg-surface p-4 shadow-sm', className)}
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
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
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
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-sm font-medium whitespace-nowrap',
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
      className={cn('rounded-lg border-l-4 border p-3', TONE[tone])}
    >
      {title ? <p className="font-semibold">{title}</p> : null}
      {children ? <div className={cn(title ? 'mt-1' : '', 'text-sm')}>{children}</div> : null}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-border p-6 text-center">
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
  'block w-full min-h-11 rounded-lg border border-border bg-surface px-3 py-2 text-base text-fg placeholder:text-muted';

export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">
        {label}
      </label>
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
      aria-invalid={hasError || undefined}
      aria-describedby={describedBy(rest.id, hasHint, hasError)}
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

export function Checkbox({ label, ...rest }: ComponentProps<'input'> & { label: ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input type="checkbox" {...rest} className="size-5 accent-[var(--primary)]" />
      <span>{label}</span>
    </label>
  );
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
