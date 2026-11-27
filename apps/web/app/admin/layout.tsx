import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Admin / Management Portal | CareBridge' };

export default function AdminPortalLayout({ children }: { children: ReactNode }) {
  return <div data-portal="admin">{children}</div>;
}
