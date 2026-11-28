'use client';
import { useEffect } from 'react';

/** Marks <html data-hydrated> once React is interactive (the e2e suite waits for it). */
export function HydrationMarker() {
  useEffect(() => {
    document.documentElement.dataset.hydrated = '1';
  }, []);
  return null;
}
