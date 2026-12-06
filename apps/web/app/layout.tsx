import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { HydrationMarker } from '@/components/hydration-marker';
import { THEME_BOOT_SCRIPT } from '@/components/theme-toggle';
import './globals.css';
import './care-front.css';

export const metadata: Metadata = {
  title: 'CareBridge',
  description: 'CareBridge Operations Platform',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#254b38' },
    { media: '(prefers-color-scheme: dark)', color: '#141b16' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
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
