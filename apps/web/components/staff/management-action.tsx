'use client';

import { Button } from '@carebridge/ui';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ActionError, useAction } from './use-action';

export type ManagementActionName =
  | 'prepare'
  | 'approveWeek'
  | 'rejectWeek'
  | 'propose'
  | 'reviewChange'
  | 'withdrawChange'
  | 'provision'
  | 'updateStaff'
  | 'delegate';

export function ManagementForm({
  children,
  label,
  build,
  clear = false,
}: {
  children?: ReactNode;
  label: string;
  build: (fields: FormData) => Record<string, unknown> & { action: ManagementActionName };
  clear?: boolean;
}) {
  const { busy, error, run, setError } = useAction();
  const [saved, setSaved] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setSaved(false);
    try {
      const input = build(new FormData(form));
      const result = await run('/api/staff/management', input);
      if (result.ok && clear) form.reset();
      setSaved(result.ok);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Check the form and try again');
    }
  }
  return (
    <form className="space-y-3" onSubmit={submit}>
      {children}
      <ActionError error={error} />
      {saved && (
        <p role="status" className="text-sm text-success">
          Saved
        </p>
      )}
      <Button type="submit" busy={busy}>
        {label}
      </Button>
    </form>
  );
}

export const field = (fields: FormData, key: string) => String(fields.get(key) ?? '');
export const cents = (fields: FormData, key: string) =>
  Math.round(Number(field(fields, key)) * 100);
