'use client';
import { useEffect, useSyncExternalStore } from 'react';

type Theme = 'system' | 'light' | 'dark';
const NEXT: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' };
const LABEL: Record<Theme, string> = {
  system: 'Theme: system',
  light: 'Theme: light',
  dark: 'Theme: dark',
};

function read(): Theme {
  try {
    const v = localStorage.getItem('cb-theme');
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

/** Light / dark / follow the system. The choice stays on this device only. */
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
}

export function ThemeToggle() {
  // The server renders "system"; the browser then shows the saved choice.
  const theme = useSyncExternalStore(subscribe, read, () => 'system' as Theme);
  // Restore the attribute if document hydration reconciled the pre-paint script.
  useEffect(() => applyTheme(read()), []);
  const change = () => {
    const next = NEXT[theme];
    try {
      if (next === 'system') localStorage.removeItem('cb-theme');
      else localStorage.setItem('cb-theme', next);
    } catch {
      /* storage unavailable: the choice lasts for this page only */
    }
    applyTheme(next);
    listeners.forEach((fn) => fn());
  };
  return (
    <button
      type="button"
      onClick={change}
      className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-muted hover:bg-surface-2"
    >
      {LABEL[theme]}
    </button>
  );
}

/** Runs before paint so a saved theme never flashes. */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem('cb-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}`;
