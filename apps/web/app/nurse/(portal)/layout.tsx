import { onboarding } from '@carebridge/app';
import { Alert } from '@carebridge/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { BottomNav } from '@/components/nurse/bottom-nav';
import { SignOutButton } from '@/components/nurse/sign-out-button';
import { ThemeToggle } from '@/components/theme-toggle';
import { nursePage } from '@/server/page';

/** Signed-in nurse portal: header, Bench Hold / Inactive banner (N-2.4), bottom navigation. */
export default async function NursePortalShell({ children }: { children: ReactNode }) {
  const ctx = await nursePage();
  const me = await onboarding.getMe(ctx);
  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-border bg-surface px-4 py-2">
        <Link href="/nurse" className="flex min-h-11 items-center font-semibold text-primary">
          CareBridge
        </Link>
        <div className="flex items-center gap-1">
          <span className="hidden text-sm text-muted sm:inline">{me.displayName}</span>
          <ThemeToggle />
          <SignOutButton />
        </div>
      </header>
      {me.hold ? (
        <div className="px-4 pt-3">
          <Alert
            tone="warning"
            title={
              me.hold.stage === 'BENCH_HOLD' ? 'You are on Bench Hold' : 'Your account is Inactive'
            }
          >
            New assignments are blocked.{' '}
            <Link href="/nurse/status" className="font-semibold underline">
              What this means
            </Link>
          </Alert>
        </div>
      ) : null}
      <main id="main" className="flex-1 px-4 pb-28 pt-4">
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
