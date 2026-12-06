import Link from 'next/link';
import type { ReactNode } from 'react';
import { Spinner } from '@carebridge/ui';

// Adapted from the MIT-licensed Uiverse components listed in uiverse-license.txt.
export function ApplyLink({ children }: { children: ReactNode }) {
  return (
    <Link href="/nurse/sign-up" className="uiverse-expand">
      <span className="uiverse-circle" aria-hidden="true">
        <span />
      </span>
      <span className="uiverse-expand-label">{children}</span>
    </Link>
  );
}

export function FlowSubmit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button type="submit" className="uiverse-flow" disabled={busy} aria-busy={busy || undefined}>
      <span>{children}</span>
      {busy ? (
        <Spinner />
      ) : (
        <span className="uiverse-flow-arrows" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
    </button>
  );
}
