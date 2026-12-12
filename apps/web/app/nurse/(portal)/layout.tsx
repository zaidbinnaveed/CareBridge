import { onboarding } from '@carebridge/app';
import { Alert } from '@carebridge/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { BottomNav } from '@/components/nurse/bottom-nav';
import { SignOutButton } from '@/components/nurse/sign-out-button';
import { ThemeToggle } from '@/components/theme-toggle';
import { WorkspaceShell, type WorkspaceLink } from '@/components/workspace-shell';
import { nursePage } from '@/server/page';

const links: readonly WorkspaceLink[] = [
  { href: '/nurse', label: 'Home', icon: 'home' },
  { href: '/nurse/schedule', label: 'Schedule', icon: 'calendar', also: ['/nurse/shifts'] },
  { href: '/nurse/timesheets', label: 'Timesheets', icon: 'tasks' },
  { href: '/nurse/payments', label: 'Pay', icon: 'pay' },
  { href: '/nurse/credentials', label: 'Credentials', icon: 'lock' },
  { href: '/nurse/onboarding', label: 'Onboarding', icon: 'tasks' },
  { href: '/nurse/channels', label: 'Team channels', icon: 'message' },
  { href: '/nurse/profile', label: 'Profile and availability', icon: 'profile' },
  { href: '/nurse/status', label: 'Account status', icon: 'pulse' },
];

export default async function NursePortalShell({ children }: { children: ReactNode }) {
  const ctx = await nursePage();
  const [me, alerts] = await Promise.all([onboarding.getMe(ctx), onboarding.getAlerts(ctx)]);
  return (
    <WorkspaceShell
      portal="nurse"
      title="Nursing"
      accountLabel="Nursing professional"
      accountName={me.displayName}
      links={links}
      notices={
        <>
          <p className="font-semibold">Nurse alerts</p>
          <p className="mt-1 text-sm text-muted">
            {alerts.length === 0
              ? 'Nothing needs your attention.'
              : alerts.length +
                (alerts.length === 1
                  ? ' alert needs your attention.'
                  : ' alerts need your attention.')}
          </p>
          {alerts.length > 0 && (
            <Link
              className="mt-2 inline-block text-sm font-semibold text-primary underline"
              href="/nurse#alerts-heading"
            >
              View alerts
            </Link>
          )}
        </>
      }
      controls={
        <div className="mt-2 flex gap-1">
          <ThemeToggle />
          <SignOutButton />
        </div>
      }
      banner={
        me.hold ? (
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
        ) : undefined
      }
      mobileBar={<BottomNav />}
    >
      {children}
    </WorkspaceShell>
  );
}
