import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Referral Partner Portal | CareBridge' };

export default function PartnerPortalLayout({ children }: { children: ReactNode }) {
  return <div data-portal="partner">{children}</div>;
}
