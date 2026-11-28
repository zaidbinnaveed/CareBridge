'use client';
import { useEffect } from 'react';

/** Installable PWA: registers the nurse portal's service worker (scope /nurse/). */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/nurse/' }).catch(() => {
      /* offline support is a convenience; the portal works without it */
    });
  }, []);
  return null;
}
