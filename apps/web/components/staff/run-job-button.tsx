'use client';
import { Button } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';

export function RunJobButton({ name }: { name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end">
      <Button
        variant="secondary"
        busy={busy}
        aria-label={`Run ${name} now`}
        onClick={async () => {
          setBusy(true);
          const r = await api(`/api/staff/jobs/${name}/run`, { method: 'POST' });
          setBusy(false);
          if (!r.ok) return setError(r.error.message);
          setError(null);
          router.refresh();
        }}
      >
        Run now
      </Button>
      {error ? (
        <span role="alert" className="text-sm text-danger">
          {error}
        </span>
      ) : null}
    </span>
  );
}
