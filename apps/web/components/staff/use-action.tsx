'use client';
/** POST to a staff endpoint, show its error, refresh the server-rendered page on success. */
import { Alert } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, type ApiResult } from '@/lib/api';

export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run<T = unknown>(path: string, body?: unknown): Promise<ApiResult<T>> {
    setBusy(true);
    setError(null);
    const r = await api<T>(path, { method: 'POST', ...(body !== undefined ? { body } : {}) });
    setBusy(false);
    if (!r.ok) setError(r.error.message);
    else router.refresh();
    return r;
  }

  return { busy, error, setError, run };
}

export function ActionError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <Alert tone="danger" role="alert" title="That did not work">
      {error}
    </Alert>
  );
}
