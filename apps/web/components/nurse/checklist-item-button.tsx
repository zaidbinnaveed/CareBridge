'use client';
import { Button } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';

/** N-4.2: tick one checklist item. */
export function ChecklistItemButton({
  shiftId,
  itemKey,
  label,
}: {
  shiftId: string;
  itemKey: string;
  label: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end">
      <Button
        variant="secondary"
        busy={busy}
        aria-label={`Mark done: ${label}`}
        onClick={async () => {
          setBusy(true);
          const r = await api(`/api/nurse/shifts/${shiftId}/checklist/${itemKey}`, {
            method: 'POST',
          });
          setBusy(false);
          if (!r.ok) return setError(r.error.message);
          router.refresh();
        }}
      >
        Mark done
      </Button>
      {error ? (
        <span role="alert" className="text-sm text-danger">
          {error}
        </span>
      ) : null}
    </span>
  );
}
