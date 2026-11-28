'use client';
import { Alert, Button, Field, Select } from '@carebridge/ui';
import { useState } from 'react';
import { ActionError, useAction } from './use-action';

interface FatigueWarning {
  kind: 'CONSECUTIVE_LONG_DAYS' | 'SAME_NURSE_STREAK';
  days: number;
  endingOn: string;
}

const describe = (w: FatigueWarning) =>
  w.kind === 'CONSECUTIVE_LONG_DAYS'
    ? `${w.days} consecutive days with a 16-hour shift (to ${w.endingOn})`
    : `${w.days}-day streak on the same episode (to ${w.endingOn})`;

/** Assign a Bench Approved nurse (BR-1); BR-13 fatigue is a warning staff can override. */
export function ShiftAssign({
  shiftId,
  nurses,
}: {
  shiftId: string;
  nurses: { id: string; displayName: string; roleTier: string }[];
}) {
  const { busy, error, setError, run } = useAction();
  const [nurseId, setNurseId] = useState(nurses[0]?.id ?? '');
  const [warnings, setWarnings] = useState<FatigueWarning[] | null>(null);

  async function assign(acknowledgeFatigueWarning: boolean) {
    const r = await run(`/api/staff/shifts/${shiftId}/assign`, {
      nurseId,
      acknowledgeFatigueWarning,
    });
    if (!r.ok && r.error.code === 'FATIGUE_WARNING') {
      setError(null);
      setWarnings((r.error.details as { warnings: FatigueWarning[] }).warnings);
    } else if (r.ok) setWarnings(null);
  }

  if (nurses.length === 0) {
    return <p className="text-sm text-muted">No Bench Approved nurse with this role.</p>;
  }
  return (
    <div className="space-y-2">
      <ActionError error={error} />
      {warnings ? (
        <Alert tone="warning" title="Fatigue warning (BR-13)">
          <ul className="list-disc pl-5">
            {warnings.map((w, i) => (
              <li key={i}>{describe(w)}</li>
            ))}
          </ul>
          <div className="mt-2">
            <Button variant="secondary" busy={busy} onClick={() => assign(true)}>
              Assign anyway
            </Button>
          </div>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 grow">
          <Field id={`nurse-${shiftId}`} label="Nurse">
            <Select
              id={`nurse-${shiftId}`}
              value={nurseId}
              onChange={(e) => {
                setNurseId(e.target.value);
                setWarnings(null);
              }}
            >
              {nurses.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.displayName} ({n.roleTier})
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Button busy={busy} onClick={() => assign(false)} disabled={!nurseId}>
          Assign
        </Button>
      </div>
    </div>
  );
}
