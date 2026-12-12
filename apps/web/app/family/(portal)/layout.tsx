import type { ReactNode } from 'react';
import { SignOutButton } from '@/components/nurse/sign-out-button';
import { ThemeToggle } from '@/components/theme-toggle';
import { WorkspaceShell } from '@/components/workspace-shell';
import { familyPage } from '@/server/page';

export default async function PortalShell({ children }: { children: ReactNode }) {
  await familyPage();
  return (
    <WorkspaceShell
      portal="family"
      title="Family"
      accountLabel="Family account"
      links={[{ href: '/family', label: 'Your care', icon: 'home', also: ['/family/episodes'] }]}
      controls={
        <div className="mt-2 flex gap-1">
          <ThemeToggle />
          <SignOutButton kind="family" />
        </div>
      }
    >
      {children}
    </WorkspaceShell>
  );
}
