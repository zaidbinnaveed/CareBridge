/** Header, navigation and main landmark for the staff portals (Admin / Operations). */
import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/theme-toggle';
import { can, type StaffActor } from '@carebridge/domain';
import { ROLE } from '@/lib/labels';
import Link from 'next/link';
import { WorkspaceShell } from '@/components/workspace-shell';
import { SignOutButton } from './sign-out-button';

export type StaffPortal = 'admin' | 'ops';

export const STAFF_NAV: Record<StaffPortal, { href: string; label: string }[]> = {
  admin: [
    { href: '/admin', label: 'Nurses' },
    { href: '/admin/dashboard', label: 'Dashboard' },
    { href: '/admin/reconciliation', label: 'Reconciliation' },
    { href: '/admin/configuration', label: 'Configuration' },
    { href: '/admin/reports', label: 'Reports' },
    { href: '/admin/staff', label: 'Staff users' },
    { href: '/admin/partners', label: 'Referral partners' },
    { href: '/admin/timesheets', label: 'Timesheet approvals' },
    { href: '/admin/payouts', label: 'Payouts' },
    { href: '/admin/jobs', label: 'Jobs' },
    { href: '/admin/audit', label: 'Audit log' },
  ],
  ops: [
    { href: '/ops', label: 'Tasks' },
    { href: '/ops/leads', label: 'Leads' },
    { href: '/ops/episodes', label: 'Episodes' },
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
  actor,
  children,
}: {
  portal: StaffPortal;
  staffName: string;
  actor: StaffActor;
  children: ReactNode;
}) {
  const links = STAFF_NAV[portal]
    .filter(({ href }) => {
      if (['/admin/dashboard', '/admin/reconciliation', '/admin/reports'].includes(href))
        return can(actor, 'management.view', {});
      if (href === '/admin/configuration') return can(actor, 'config.view', {});
      if (href === '/admin/partners') return can(actor, 'partner.manage', {});
      if (href === '/admin/staff') return can(actor, 'staff.manage', {});
      if (href === '/admin/audit') return can(actor, 'auditLog.view', {});
      if (href === '/ops/leads') return can(actor, 'lead.view', {});
      if (href === '/ops/episodes')
        return can(actor, 'quote.view', { coordinatorId: actor.staffUserId });
      return true;
    })
    .map((item) => (item.href === '/admin' ? { ...item, also: ['/admin/nurses'] } : item));
  return (
    <WorkspaceShell
      portal={portal}
      title={PORTAL_NAME[portal]}
      accountName={staffName}
      accountLabel={actor.roles.map((role) => ROLE[role] ?? role).join(' · ')}
      links={links}
      notices={
        portal === 'ops' && can(actor, 'task.view', {}) ? (
          <Link className="font-semibold text-primary underline" href="/ops">
            Open operational tasks
          </Link>
        ) : undefined
      }
      controls={
        <div className="mt-2 flex flex-wrap gap-1">
          <ThemeToggle />
          <SignOutButton portal={portal} />
        </div>
      }
    >
      {children}
    </WorkspaceShell>
  );
}
