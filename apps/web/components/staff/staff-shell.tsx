/** Header, navigation and main landmark for the staff portals (Admin / Operations). */
import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/theme-toggle';
import { ROLE } from '@/lib/labels';
import { StaffNav } from './staff-nav';
import { SignOutButton } from './sign-out-button';

export type StaffPortal = 'admin' | 'ops';

export const STAFF_NAV: Record<StaffPortal, { href: string; label: string }[]> = {
  admin: [
    { href: '/admin', label: 'Nurses' },
    { href: '/admin/timesheets', label: 'Timesheet approvals' },
    { href: '/admin/payouts', label: 'Payouts' },
    { href: '/admin/jobs', label: 'Jobs' },
    { href: '/admin/audit', label: 'Audit log' },
  ],
  ops: [
    { href: '/ops', label: 'Tasks' },
    { href: '/ops/shifts', label: 'Shifts' },
    { href: '/ops/timesheets', label: 'Timesheets' },
    { href: '/ops/geo-exceptions', label: 'Geolocation exceptions' },
  ],
};

const PORTAL_NAME: Record<StaffPortal, string> = {
  admin: 'Admin / Management',
  ops: 'Operations',
};

export function StaffShell({
  portal,
  staffName,
  roles,
  children,
}: {
  portal: StaffPortal;
  staffName: string;
  roles: readonly string[];
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="min-w-0">
            <p className="text-lg font-bold">CareBridge · {PORTAL_NAME[portal]}</p>
            <p className="text-sm text-muted">
              {staffName} · {roles.map((r) => ROLE[r] ?? r).join(', ')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <ThemeToggle />
            <SignOutButton portal={portal} />
          </div>
        </div>
        <StaffNav links={STAFF_NAV[portal]} />
      </header>
      <main id="main" className="mx-auto max-w-5xl px-4 py-6">
        {children}
      </main>
    </div>
  );
}
