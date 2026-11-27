import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Operations Portal | CareBridge' };

export default function OpsPortalLayout({ children }: { children: ReactNode }) {
  return <div data-portal="ops">{children}</div>;
}
