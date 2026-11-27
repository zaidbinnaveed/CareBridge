import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Patient / Family Portal | CareBridge' };

export default function FamilyPortalLayout({ children }: { children: ReactNode }) {
  return <div data-portal="family">{children}</div>;
}
