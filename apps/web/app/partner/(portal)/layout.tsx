import type { ReactNode } from 'react';
import { SignOutButton } from '@/components/nurse/sign-out-button';
import { ThemeToggle } from '@/components/theme-toggle';
import { WorkspaceShell } from '@/components/workspace-shell';
import { partnerPage } from '@/server/page';

export default async function PortalShell({ children }: { children: ReactNode }) {
  await partnerPage();
  return (
    <WorkspaceShell
      portal="partner"
      title="Referral partners"
      accountLabel="Referral partners account"
      links={[
        { href: '/partner', label: 'Referrals', icon: 'tasks', also: ['/partner/referrals'] },
      ]}
      controls={
        <div className="mt-2 flex gap-1">
          <ThemeToggle />
          <SignOutButton kind="partner" />
        </div>
      }
    >
      {children}
    </WorkspaceShell>
  );
}
