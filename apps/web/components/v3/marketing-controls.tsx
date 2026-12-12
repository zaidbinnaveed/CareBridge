'use client';

import Link from 'next/link';
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { WorkspaceIcon } from '../workspace-icon';
import { Wordmark } from './brand';

const links = [
  ['#platform', 'Platform'],
  ['#portals', 'Portals'],
  ['#journey', 'How it works'],
];

export function MarketingNavigation() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <header className="v3-nav">
      <div className="v3-wrap v3-nav-inner">
        <Wordmark />
        <nav className="v3-nav-links" aria-label="Main navigation">
          {links.map(([href, label]) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>
        <div className="v3-nav-actions">
          <Link className="v3-nav-signin" href="/nurse/sign-in">
            Sign in
          </Link>
          <Link className="v3-nav-apply" href="/nurse/sign-up">
            Apply as a nurse <WorkspaceIcon name="arrow" />
          </Link>
          <button
            type="button"
            className="v3-nav-menu"
            aria-label="Open navigation"
            onClick={() => dialog.current?.showModal()}
          >
            <WorkspaceIcon name="menu" />
          </button>
        </div>
      </div>
      <dialog ref={dialog} className="v3-public-drawer" aria-labelledby="public-drawer-title">
        <div>
          <h2 id="public-drawer-title">Explore CareBridge</h2>
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => dialog.current?.close()}
          >
            <WorkspaceIcon name="close" />
          </button>
        </div>
        <nav aria-label="Mobile navigation">
          {links.map(([href, label]) => (
            <a key={href} href={href} onClick={() => dialog.current?.close()}>
              {label}
              <WorkspaceIcon name="arrow" />
            </a>
          ))}
          <Link href="/nurse/sign-up" onClick={() => dialog.current?.close()}>
            Apply as a nurse <WorkspaceIcon name="arrow" />
          </Link>
        </nav>
      </dialog>
    </header>
  );
}

function readMotion() {
  return document.documentElement.dataset.motion === 'paused';
}

function subscribeMotion(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-motion'],
  });
  return () => observer.disconnect();
}

export function MotionPreference() {
  const paused = useSyncExternalStore(subscribeMotion, readMotion, () => false);
  return (
    <label className="v3-motion-preference" data-component="CB-U05">
      <input
        type="checkbox"
        role="switch"
        checked={paused}
        onChange={(event) => {
          const value = event.currentTarget.checked;
          document.documentElement.dataset.motion = value ? 'paused' : 'active';
          try {
            localStorage.setItem('carebridge-motion', value ? 'paused' : 'active');
          } catch {
            // The current page still honours the preference if storage is unavailable.
          }
        }}
      />
      <span aria-hidden="true" className="v3-switch-track">
        <i />
      </span>
      Reduce motion
    </label>
  );
}

export function Reveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = target.current;
    if (!element || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          element.dataset.revealed = 'true';
          observer.disconnect();
        }
      },
      { threshold: 0.14 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={target} className={'v3-reveal ' + className}>
      {children}
    </div>
  );
}
