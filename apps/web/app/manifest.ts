import type { MetadataRoute } from 'next';

/** Installable nurse portal (mobile-first PWA: nurses clock in on their phones). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'CareBridge Nurse',
    short_name: 'CareBridge',
    description: 'Shifts, clock in and out, timesheets and pay for CareBridge nurses.',
    start_url: '/nurse',
    scope: '/nurse/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f6f5ee',
    theme_color: '#254b38',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
