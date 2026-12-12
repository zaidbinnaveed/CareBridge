'use client';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';

export function SignOutButton({
  kind = 'nurse',
}: {
  kind?: 'nurse' | 'staff' | 'family' | 'partner';
}) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-muted hover:bg-surface-2"
      onClick={async () => {
        await api(`/api/auth/${kind}/sign-out`, { method: 'POST' });
        router.replace(kind === 'staff' ? '/ops/sign-in' : `/${kind}/sign-in`);
        router.refresh();
      }}
    >
      Sign out
    </button>
  );
}
