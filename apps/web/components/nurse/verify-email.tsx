'use client';
import { Alert, Button } from '@carebridge/ui';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';

/** The token is only sent when the person presses the button (link scanners never confirm). */
export function VerifyEmail({ token }: { token: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');
  async function confirm() {
    setState('busy');
    const r = await api<{ email: string }>('/api/auth/verify-email', { body: { token } });
    if (r.ok) {
      setMessage(r.data.email);
      setState('done');
    } else {
      setMessage(r.error.message);
      setState('error');
    }
  }
  if (state === 'done') {
    return (
      <Alert tone="success" title="Email confirmed">
        <p>
          {message} is confirmed.{' '}
          <Link className="font-semibold underline" href="/nurse/sign-in">
            Sign in
          </Link>
        </p>
      </Alert>
    );
  }
  return (
    <div className="space-y-4">
      {state === 'error' ? <Alert tone="danger">{message}</Alert> : null}
      <Button onClick={confirm} busy={state === 'busy'} disabled={!token}>
        Confirm my email
      </Button>
    </div>
  );
}
