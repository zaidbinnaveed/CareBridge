import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/theme-toggle';
import { ApplyLink } from './uiverse-actions';

export function CareBridgeMark() {
  return (
    <Link href="/" className="care-wordmark" aria-label="CareBridge home">
      <span className="care-mark" aria-hidden="true" />
      CareBridge
    </Link>
  );
}

export function CarePhoto({
  className = '',
  priority = false,
}: {
  className?: string;
  priority?: boolean;
}) {
  return (
    <div className={`care-photo ${className}`}>
      <Image
        src="/images/home-nursing.webp"
        alt="A home nurse walking alongside an older woman"
        fill
        preload={priority}
        sizes="(max-width: 760px) 100vw, 58vw"
      />
    </div>
  );
}

const AUTH_IDENTITY = {
  nurse: { label: 'Nursing portal', title: 'Good care starts with you.' },
  admin: { label: 'Management portal', title: 'Stay on top of care operations.' },
  ops: { label: 'Operations portal', title: 'Keep each shift on track.' },
} as const;

export function CareAuthShell({
  children,
  portal = 'nurse',
  mode = 'sign-in',
}: {
  children: ReactNode;
  portal?: keyof typeof AUTH_IDENTITY;
  mode?: 'sign-in' | 'sign-up' | 'verify';
}) {
  const { label, title } = AUTH_IDENTITY[portal];
  const nurse = portal === 'nurse';
  return (
    <div className={`care-auth care-auth--${portal} care-auth--${mode}`}>
      <header className="care-nav">
        <CareBridgeMark />
        <div className="care-nav-actions">
          {mode === 'sign-in' ? (
            <Link className="care-text-link" href={nurse ? '/admin/sign-in' : '/nurse/sign-in'}>
              {nurse ? 'Staff sign-in' : 'Nurse sign-in'}
            </Link>
          ) : (
            <Link className="care-text-link" href={`/${portal}/sign-in`}>
              Sign in
            </Link>
          )}
          <ThemeToggle />
        </div>
      </header>
      <main id="main" className="care-auth-layout">
        <div className="care-auth-photo" aria-hidden="true">
          {nurse ? (
            <CarePhoto />
          ) : (
            <div className="care-staff-art">
              <i />
              <i />
              <i />
            </div>
          )}
          <div className="care-auth-caption">
            <p className="care-auth-caption-label">{label}</p>
            <p>{title}</p>
          </div>
        </div>
        <div className="care-auth-panel">
          <p className="care-kicker">{label}</p>
          {children}
          {mode === 'sign-in' ? (
            <div className="care-auth-invite">
              <p>{nurse ? 'New to CareBridge?' : 'Joining the CareBridge team?'}</p>
              {nurse ? (
                <ApplyLink>Sign up as a nurse</ApplyLink>
              ) : (
                <Link className="care-text-link" href={`/${portal}/sign-up`}>
                  How to get staff access
                </Link>
              )}
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
