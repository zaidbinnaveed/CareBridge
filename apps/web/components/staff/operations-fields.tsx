import { Input } from '@carebridge/ui';
import type { ComponentProps, ReactNode } from 'react';

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}

export function OperationsInput({ label, ...input }: ComponentProps<'input'> & { label: string }) {
  return (
    <Field label={label}>
      <Input {...input} />
    </Field>
  );
}
