import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { ServiceWorkerRegistration } from '@/components/nurse/sw-register';

export const metadata: Metadata = {
  title: 'Nursing Professional Portal | CareBridge',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'CareBridge Nurse', statusBarStyle: 'default' },
};

export default function NursePortalLayout({ children }: { children: ReactNode }) {
  return (
    <div data-portal="nurse">
      <ServiceWorkerRegistration />
      {children}
    </div>
  );
}
