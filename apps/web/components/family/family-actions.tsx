'use client';

import type { FamilyCommand, FamilyStaffCommand } from '@carebridge/domain/schemas';
import { Alert, Button, Field, Input } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent } from 'react';
import { api, fieldError } from '@/lib/api';

function useFamilyAction(endpoint: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(command: FamilyCommand | FamilyStaffCommand) {
    setBusy(true);
    setError(null);
    const result = await api(endpoint, { body: command });
    setBusy(false);
    if (!result.ok) {
      setError(
        fieldError(result.error, 'amountCents') ??
          fieldError(result.error, 'password') ??
          result.error.message,
      );
      return false;
    }
    router.refresh();
    return true;
  }
  return { submit, busy, error };
}

export function FamilyProvision({ endpoint }: { endpoint: string }) {
  const fieldId = useId();
  const { submit, busy, error } = useFamilyAction(endpoint);
  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (
          await submit({
            action: 'provision',
            password: String(new FormData(form).get('password')),
          })
        )
          form.reset();
      }}
    >
      <p className="text-sm">
        Confirm the payer’s identity and email before giving them an initial password.
      </p>
      <Field id={fieldId} label="Initial password" hint="At least 12 characters.">
        <Input
          id={fieldId}
          name="password"
          type="password"
          minLength={12}
          maxLength={200}
          autoComplete="new-password"
          required
        />
      </Field>
      <Button type="submit" busy={busy}>
        Provision family access
      </Button>
      {error && <Alert tone="danger">{error}</Alert>}
    </form>
  );
}

export function FamilyAmountForm({
  endpoint,
  action,
  currency,
}: {
  endpoint: string;
  action: 'deposit' | 'requestIncrease';
  currency: string;
}) {
  const fieldId = useId();
  const { submit, busy, error } = useFamilyAction(endpoint);
  const attempt = useRef<{ amountCents: number; reference: string } | null>(null);
  const deposit = action === 'deposit';

  async function submitAmount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const amountCents = Math.round(Number(new FormData(form).get('amount')) * 100);
    if (action === 'deposit') {
      if (attempt.current?.amountCents !== amountCents) {
        attempt.current = { amountCents, reference: crypto.randomUUID() };
      }
      if (!(await submit({ action, ...attempt.current }))) return;
      attempt.current = null;
    } else if (!(await submit({ action, amountCents }))) return;
    form.reset();
  }

  return (
    <form className="space-y-3" onSubmit={submitAmount}>
      <Field
        id={fieldId}
        label={deposit ? `Deposit amount (${currency})` : `Proposed weekly cap (${currency})`}
      >
        <Input
          id={fieldId}
          name="amount"
          type="number"
          min="0.01"
          step="0.01"
          max="21474836.47"
          required
        />
      </Field>
      <Button type="submit" busy={busy}>
        {deposit ? 'Simulate deposit' : 'Request cap increase'}
      </Button>
      {error && <Alert tone="danger">{error}</Alert>}
    </form>
  );
}

export function FamilyCapDecision({
  endpoint,
  requestId,
}: {
  endpoint: string;
  requestId: string;
}) {
  const { submit, busy, error } = useFamilyAction(endpoint);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          busy={busy}
          onClick={() => void submit({ action: 'respond', requestId, accept: true })}
        >
          Accept increase
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => void submit({ action: 'respond', requestId, accept: false })}
        >
          Decline increase
        </Button>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
    </div>
  );
}
