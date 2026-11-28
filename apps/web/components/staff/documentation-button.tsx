'use client';
import { Button } from '@carebridge/ui';
import { ActionError, useAction } from './use-action';

/** Phase 1 only: flips the FAKE clinical record system's documentation flag (BR-11). */
export function DocumentationButton({ shiftId }: { shiftId: string }) {
  const { busy, error, run } = useAction();
  return (
    <div className="space-y-1">
      <ActionError error={error} />
      <Button
        variant="secondary"
        busy={busy}
        aria-describedby={`doc-hint-${shiftId}`}
        onClick={() => run(`/api/staff/shifts/${shiftId}/documentation`, { complete: true })}
      >
        Mark documentation complete
      </Button>
      <p id={`doc-hint-${shiftId}`} className="text-sm text-muted">
        (fake clinical record system, Phase 1)
      </p>
    </div>
  );
}
