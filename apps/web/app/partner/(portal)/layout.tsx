import Link from 'next/link';
import type { ReactNode } from 'react';
import { SignOutButton } from '@/components/nurse/sign-out-button';

export default function PartnerShell({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b border-border bg-surface">
        <nav
          className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3"
          aria-label="Partner portal"
        >
          <Link className="font-semibold" href="/partner">
            CareBridge Partners
          </Link>
          <SignOutButton kind="partner" />
        </nav>
      </header>
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6">{children}</main>
    </>
  );
}
