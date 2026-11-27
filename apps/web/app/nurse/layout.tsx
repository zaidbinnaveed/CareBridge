import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Nursing Professional Portal | CareBridge' };

export default function NursePortalLayout({ children }: { children: ReactNode }) {
  return <div data-portal="nurse">{children}</div>;
}
