import type { ReactNode } from 'react';
import { StaffPortalLayout } from '@/components/staff/portal-layout';

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <StaffPortalLayout portal="admin">{children}</StaffPortalLayout>;
}
