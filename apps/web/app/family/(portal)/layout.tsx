import Link from 'next/link';
import type { ReactNode } from 'react';
import { SignOutButton } from '@/components/nurse/sign-out-button';

export default function FamilyShell({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b border-border bg-surface">
        <nav
          className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3"
          aria-label="Family portal"
        >
          <Link className="font-semibold" href="/family">
            CareBridge Family
          </Link>
          <SignOutButton kind="family" />
        </nav>
      </header>
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6">{children}</main>
    </>
  );
}
