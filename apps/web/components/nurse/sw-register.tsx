'use client';
import { useEffect } from 'react';

/** Installable PWA: registers the nurse portal's service worker (scope /nurse/). */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const workers = navigator.serviceWorker;
    if (process.env.NODE_ENV === 'development') {
      void workers
        .getRegistration('/nurse/')
        .then((registration) => {
          if (registration?.active?.scriptURL === new URL('/sw.js', location.origin).href) {
            return registration.unregister();
          }
        })
        .catch(() => undefined);
      return;
    }
    void workers.register('/sw.js', { scope: '/nurse/' }).catch(() => {
      /* offline support is a convenience; the portal works without it */
    });
  }, []);
  return null;
}
