'use client';

import { useEffect } from 'react';

export function AmbientMotion() {
  useEffect(() => {
    if (!window.IntersectionObserver) return;
    const sections = document.querySelectorAll<HTMLElement>('[data-ambient]');
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        (target as HTMLElement).dataset.ambient = isIntersecting ? 'playing' : 'paused';
      }
    });
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);
  return null;
}
