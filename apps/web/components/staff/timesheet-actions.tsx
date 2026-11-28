'use client';
import { Button, Field, Textarea } from '@carebridge/ui';
import { useState } from 'react';
import { ActionError, useAction } from './use-action';
import { DocumentationButton } from './documentation-button';

export function TimesheetActions({
  timesheetId,
  shiftId,
  steps,
  canAcceptVariance,
  canMarkDocumentation,
}: {
  timesheetId: string;
  shiftId: string;
  steps: { step: string; label: string }[];
  canAcceptVariance: boolean;
  canMarkDocumentation: boolean;
}) {
  const { busy, error, run } = useAction();
  const [returning, setReturning] = useState<string | null>(null);
  const [note, setNote] = useState('');
  if (steps.length === 0 && !canAcceptVariance && !canMarkDocumentation) return null;
  const decide = (step: string, decision: 'APPROVED' | 'RETURNED') =>
    run(`/api/staff/timesheets/${timesheetId}/decision`, {
      step,
      decision,
      ...(note.trim() ? { note: note.trim() } : {}),
    });

  return (
    <div className="space-y-2">
      <ActionError error={error} />
      <div className="flex flex-wrap gap-2">
        {steps.map(({ step, label }) => (
          <span key={step} className="flex flex-wrap gap-2">
            <Button
              busy={busy}
              aria-label={`Approve: ${label}`}
              onClick={() => decide(step, 'APPROVED')}
            >
              Approve
            </Button>
            <Button
              variant="secondary"
              aria-expanded={returning === step}
              onClick={() => setReturning(returning === step ? null : step)}
            >
              Return
            </Button>
          </span>
        ))}
        {canAcceptVariance ? (
          <Button
            busy={busy}
            onClick={() => run(`/api/staff/timesheets/${timesheetId}/accept-variance`)}
          >
            Accept variance
          </Button>
        ) : null}
      </div>
      {returning ? (
        <div className="space-y-2">
          <Field id={`note-${timesheetId}`} label="Note" hint="Tell the nurse what to change.">
            <Textarea
              id={`note-${timesheetId}`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <Button
            variant="danger"
            busy={busy}
            onClick={async () => {
              const r = await decide(returning, 'RETURNED');
              if (r.ok) {
                setReturning(null);
                setNote('');
              }
            }}
          >
            Confirm return
          </Button>
        </div>
      ) : null}
      {canMarkDocumentation ? <DocumentationButton shiftId={shiftId} /> : null}
    </div>
  );
}
