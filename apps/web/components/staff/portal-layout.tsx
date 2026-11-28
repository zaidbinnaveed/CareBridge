/** The signed-in layout shared by app/admin/(portal) and app/ops/(portal). */
import type { ReactNode } from 'react';
import { staffPage } from '@/server/page';
import { staffName } from './access';
import { StaffShell, type StaffPortal } from './staff-shell';

export async function StaffPortalLayout({
  portal,
  children,
}: {
  portal: StaffPortal;
  children: ReactNode;
}) {
  const ctx = await staffPage(portal);
  return (
    <StaffShell portal={portal} staffName={await staffName(ctx)} roles={ctx.principal.actor.roles}>
      {children}
    </StaffShell>
  );
}
