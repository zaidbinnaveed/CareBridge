import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { HydrationMarker } from '@/components/hydration-marker';
import './globals.css';
import './care-front.css';
import './workspace.css';

export const metadata: Metadata = {
  title: 'CareBridge',
  description: 'CareBridge Operations Platform',
  icons: {
    icon: [
      ...[16, 32, 48].map((size) => ({
        url: '/icons/favicon-' + size + '.png',
        sizes: size + 'x' + size,
        type: 'image/png',
      })),
      { url: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#21165b',
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-dvh">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:p-3"
        >
          Skip to content
        </a>
        {children}
        <HydrationMarker />
      </body>
    </html>
  );
}
