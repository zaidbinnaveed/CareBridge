'use client';
import { Button } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';

export function SignOutButton({ portal }: { portal: 'admin' | 'ops' }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      busy={busy}
      onClick={async () => {
        setBusy(true);
        await api('/api/auth/staff/sign-out', { method: 'POST' });
        router.replace(`/${portal}/sign-in`);
        router.refresh();
      }}
    >
      Sign out
    </Button>
  );
}
