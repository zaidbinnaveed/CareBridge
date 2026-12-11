'use client';

import { Select, Textarea } from '@carebridge/ui';

import { SERVICE_TIERS } from '@carebridge/domain';
import { useRef, useState, type FormEvent } from 'react';
import { Field, OperationsInput } from './operations-fields';
import { ActionError, useAction } from './use-action';

const endpoint = '/api/staff/operations';

export function EpisodeButton({
  id,
  action,
  children,
}: {
  id: string;
  action: 'send' | 'activate' | 'pause' | 'resume' | 'close';
  children: string;
}) {
  const { busy, error, run } = useAction();
  return (
    <div className="space-y-2">
      <button
        className="btn"
        type="button"
        disabled={busy}
        onClick={() => void run(endpoint, { action, id })}
      >
        {children}
      </button>
      <ActionError error={error} />
    </div>
  );
}

export function AssessmentForm({
  id,
  bands,
  current,
}: {
  id: string;
  bands: { band: string; label: string }[];
  current: string | null;
}) {
  const { busy, error, run } = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const complexity = new FormData(event.currentTarget).get('complexity');
    await run(endpoint, { action: 'assessment', id, complexity });
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Complexity band">
        <Select name="complexity" defaultValue={current ?? ''} required>
          <option value="" disabled>
            Select a complexity band
          </option>
          {bands.map(({ band, label }) => (
            <option key={band} value={band}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <ActionError error={error} />
      <button className="btn" disabled={busy}>
        Record assessment and band
      </button>
    </form>
  );
}

export function QuoteForm({
  id,
  currency,
  change,
  previous,
}: {
  id: string;
  currency: string;
  change: boolean;
  previous?: { tier: string; weeklyHours: number; capCents: number } | undefined;
}) {
  const { busy, error, run } = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      action: change ? 'changeOrder' : 'quote',
      id,
      tier: form.get('tier'),
      weeklyHours: Number(form.get('weeklyHours')),
      capCents: Math.round(Number(form.get('cap')) * 100),
    };
    await run(endpoint, input);
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Service role">
          <Select name="tier" defaultValue={previous?.tier ?? 'RN'}>
            {SERVICE_TIERS.map((tier) => (
              <option key={tier}>{tier}</option>
            ))}
          </Select>
        </Field>
        <OperationsInput
          label="Weekly hours"
          name="weeklyHours"
          type="number"
          min="1"
          max="168"
          defaultValue={previous?.weeklyHours ?? 40}
          required
        />
        <OperationsInput
          label={'Weekly NTE cap (' + currency + ')'}
          name="cap"
          type="number"
          step="0.01"
          min="0.01"
          defaultValue={previous ? previous.capCents / 100 : undefined}
          required
        />
      </div>
      <ActionError error={error} />
      <button className="btn btn-primary" disabled={busy}>
        {change ? 'Send change order' : 'Save quote version'}
      </button>
    </form>
  );
}

export function StaffChannelForm({ id }: { id: string }) {
  const { busy, error, run } = useAction();
  const [warning, setWarning] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form).get('message');
    const result = await run('/api/staff/channels/' + id + '/messages', {
      body,
      acknowledgeWarning: warning,
    });
    if (result.ok) form.reset();
    setWarning(!result.ok && result.error.code === 'CLINICAL_KEYWORD_WARNING');
  }
  return (
    <form onSubmit={submit} className="space-y-2">
      <Field label="Operational message">
        <Textarea name="message" maxLength={1000} required onChange={() => setWarning(false)} />
      </Field>
      <ActionError error={error} />
      <button className="btn" disabled={busy}>
        {warning ? 'Confirm operational message' : 'Post message'}
      </button>
    </form>
  );
}

export function VendorFixture({ id, stage }: { id: string; stage: string }) {
  const { busy, error, run } = useAction();
  const reference = useRef<string | null>(null);
  const [notice, setNotice] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = new FormData(event.currentTarget).get('amount');
    reference.current ??= crypto.randomUUID();
    const response = await run('/api/dev/operations', {
      action: 'fund',
      id,
      amountCents: Math.round(Number(amount) * 100),
      reference: reference.current,
    });
    if (response.ok) {
      reference.current = null;
      setNotice('Synthetic deposit confirmed');
    }
  }
  async function completeCarePlan() {
    const result = await run('/api/dev/operations', { action: 'carePlan', id });
    if (result.ok) setNotice('Synthetic care-plan flag received');
  }
  async function completeAssessment() {
    const result = await run('/api/dev/operations', { action: 'assessment', id });
    if (result.ok) setNotice('Synthetic assessment flag received');
  }
  return (
    <div className="space-y-3">
      {stage === 'DISCOVERY' && (
        <button className="btn" disabled={busy} onClick={() => void completeAssessment()}>
          Simulate external assessment
        </button>
      )}
      {['CONTRACTED', 'ACTIVE', 'PAUSED'].includes(stage) && (
        <button className="btn" disabled={busy} onClick={() => void completeCarePlan()}>
          Simulate care plan created
        </button>
      )}
      {['CONTRACTED', 'ACTIVE', 'PAUSED'].includes(stage) && (
        <form onSubmit={submit} className="space-y-3">
          <OperationsInput
            label="Synthetic deposit amount"
            name="amount"
            type="number"
            min="0.01"
            step="0.01"
            required
            onChange={() => {
              reference.current = null;
              setNotice('');
            }}
          />
          <button className="btn" disabled={busy}>
            Simulate verified payment and deposit
          </button>
        </form>
      )}
      <ActionError error={error} />
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}
