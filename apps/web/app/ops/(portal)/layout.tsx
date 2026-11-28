import type { ReactNode } from 'react';
import { StaffPortalLayout } from '@/components/staff/portal-layout';

export default function OpsLayout({ children }: { children: ReactNode }) {
  return <StaffPortalLayout portal="ops">{children}</StaffPortalLayout>;
}
