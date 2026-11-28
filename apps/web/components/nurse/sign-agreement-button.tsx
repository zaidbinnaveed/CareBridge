'use client';
import { Alert, Button } from '@carebridge/ui';
import { useState } from 'react';
import { api } from '@/lib/api';

const LABEL = {
  contractor: 'Sign contractor agreement',
  privacy: 'Sign privacy acknowledgement',
} as const;

/** N-1.5 / N-1.6: opens the e-signature envelope (the fake vendor's page in Phase 1). */
export function SignAgreementButton({ kind }: { kind: 'contractor' | 'privacy' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button
        busy={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await api<{ signingUrl: string }>(`/api/nurse/agreements/${kind}/sign`, {
            method: 'POST',
          });
          if (!r.ok) {
            setBusy(false);
            setError(r.error.message);
            return;
          }
          window.location.assign(r.data.signingUrl);
        }}
      >
        {LABEL[kind]}
      </Button>
    </div>
  );
}
