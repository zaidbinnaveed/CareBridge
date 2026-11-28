'use client';
import { Alert, Button } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';

/** N-5.1: start a timesheet for a completed shift (prefilled from the clock events). */
export function CreateTimesheetButton({ shiftId }: { shiftId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button
        busy={busy}
        onClick={async () => {
          setBusy(true);
          const r = await api<{ id: string }>('/api/nurse/timesheets', { body: { shiftId } });
          setBusy(false);
          if (!r.ok) return setError(r.error.message);
          router.push(`/nurse/timesheets/${r.data.id}`);
        }}
      >
        Start timesheet
      </Button>
    </div>
  );
}
