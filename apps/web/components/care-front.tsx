import Link from 'next/link';
import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/theme-toggle';
import { ArchitecturalGrid, BrandSymbol, ConnectionPaths, Wordmark } from './v3/brand';

const identities = {
  nurse: [
    'Nursing Professional',
    'Your work, from readiness to payout.',
    'Manage credentials, find assigned shifts and follow your timesheets.',
  ],
  admin: [
    'Administration & Management',
    'Oversight for home care operations.',
    'Review approvals, reconciliation and reports.',
  ],
  ops: [
    'Operations',
    'Coordinate the work behind each visit.',
    'Manage intake, staffing and operational handoffs.',
  ],
  family: [
    'Patient & Family',
    'See what’s happening with care at home.',
    'Review your household’s schedule, agreements and updates.',
  ],
  partner: [
    'Referral Partner',
    'Follow each referral from one place.',
    'Send referrals and check their milestones.',
  ],
} as const;

export function CareAuthShell({
  children,
  portal = 'nurse',
  mode = 'sign-in',
}: {
  children: ReactNode;
  portal?: keyof typeof identities;
  mode?: 'sign-in' | 'sign-up' | 'verify';
}) {
  const [label, heading, description] = identities[portal];
  const staff = portal === 'admin' || portal === 'ops';
  return (
    <div className="v3-auth" data-mode={mode} data-portal={portal}>
      <aside className="v3-auth-art">
        <ArchitecturalGrid />
        <ConnectionPaths />
        <div className="v3-auth-story">
          <div className="v3-auth-brand">
            <BrandSymbol />
            <p className="v3-eyebrow">
              <i />
              {label}
            </p>
          </div>
          <p className="v3-auth-display">{heading}</p>
          <p>{description}</p>
        </div>
      </aside>
      <div className="v3-auth-body">
        <header>
          <Wordmark />
          <ThemeToggle />
        </header>
        <main id="main" className="v3-auth-panel">
          <p className="v3-eyebrow">
            <i />
            {label}
          </p>
          {children}
          <div className="v3-auth-links">
            {mode === 'sign-in' && portal === 'nurse' && (
              <Link href="/nurse/sign-up">Sign up as a nurse</Link>
            )}
            {mode === 'sign-in' && staff && (
              <Link href={`/${portal}/sign-up`}>How to get staff access</Link>
            )}
            {mode !== 'sign-in' && <Link href={`/${portal}/sign-in`}>Sign in</Link>}
            <Link href="/#portals">Find another portal</Link>
          </div>
        </main>
      </div>
    </div>
  );
}
