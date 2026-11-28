'use client';
import { Alert, Button, Field, Input } from '@carebridge/ui';
import { useState } from 'react';
import { ActionError, useAction } from './use-action';

interface RunResult {
  period: { start: string; end: string };
  payouts: unknown[];
  skippedNoRate: { nurseId: string; displayName: string }[];
}

export function PayoutControls({ today, canRelease }: { today: string; canRelease: boolean }) {
  const { busy, error, run } = useAction();
  const [date, setDate] = useState(today);
  const [message, setMessage] = useState<string | null>(null);

  async function prepare() {
    setMessage(null);
    const r = await run<RunResult>('/api/staff/payouts', { periodContaining: date });
    if (r.ok) {
      const skipped = r.data.skippedNoRate.map((s) => s.displayName);
      setMessage(
        `Run prepared for ${r.data.period.start} to ${r.data.period.end}: ${r.data.payouts.length} payout(s).` +
          (skipped.length ? ` Skipped (no hourly rate): ${skipped.join(', ')}.` : ''),
      );
    }
  }
  async function release() {
    setMessage(null);
    const r = await run<unknown[]>('/api/staff/payouts/release', { periodContaining: date });
    if (r.ok) setMessage(`${r.data.length} payout(s) sent to the payout rail.`);
  }
  async function settle() {
    setMessage(null);
    const r = await run<{ changed: number }>('/api/staff/payouts/fake-settle');
    if (r.ok) setMessage(`Fake payout rail settled; ${r.data.changed} payout(s) updated.`);
  }

  return (
    <div className="space-y-3">
      <ActionError error={error} />
      {message ? <Alert tone="success">{message}</Alert> : null}
      <Field id="period-date" label="Any date in the pay period">
        <Input
          id="period-date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button busy={busy} onClick={prepare} disabled={!date}>
          Prepare payout run
        </Button>
        {canRelease ? (
          <>
            <Button variant="secondary" busy={busy} onClick={release} disabled={!date}>
              Release ready payouts
            </Button>
            <Button variant="ghost" busy={busy} onClick={settle} aria-describedby="fake-rail-hint">
              Simulate rail settlement
            </Button>
          </>
        ) : null}
      </div>
      {canRelease ? (
        <p id="fake-rail-hint" className="text-sm text-muted">
          Settlement is simulated by the fake payout rail (Phase 1).
        </p>
      ) : null}
    </div>
  );
}
