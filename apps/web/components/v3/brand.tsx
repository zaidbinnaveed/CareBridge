import Link from 'next/link';
import type { ReactNode } from 'react';
import { WorkspaceIcon } from '../workspace-icon';

export function BrandSymbol({ className }: { className?: string }) {
  return (
    <svg className={className} width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
      <path fill="currentColor" d="M5 14 15 4h12v6h-9l-7 7v7H5z" />
      <path fill="currentColor" d="m31 22-10 10H9v-6h9l7-7v-7h6z" />
      <path fill="currentColor" d="m13 20 7-7 4 4-7 7z" />
    </svg>
  );
}

export function Wordmark({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="v3-wordmark" aria-label="CareBridge home">
      <BrandSymbol />
      <span>CareBridge</span>
    </Link>
  );
}

export function PrimaryLink({
  href,
  children,
  light = false,
}: {
  href: string;
  children: ReactNode;
  light?: boolean;
}) {
  return (
    <Link href={href} className="v3-primary" data-light={light} data-component="CB-U01">
      <span>
        {children}
        <WorkspaceIcon name="arrow" />
      </span>
    </Link>
  );
}

export function ArchitecturalGrid() {
  return <div className="v3-grid" data-component="CB-U12" aria-hidden="true" />;
}

export function ConnectionPaths({ className = '' }: { className?: string }) {
  return (
    <svg
      className={'v3-paths ' + className}
      aria-hidden="true"
      viewBox="0 0 840 630"
      fill="none"
      preserveAspectRatio="xMidYMid slice"
    >
      <g stroke="currentColor">
        <path d="M-90 448h302q48 0 82-34l204-204q34-34 88-34h260" />
        <path d="M-90 474h302q60 0 102-43l204-204q29-29 68-29h260" />
        <path d="M-90 500h302q74 0 122-50l204-204q20-22 48-22h260" />
        <path d="M-90 526h302q88 0 142-57l204-204q11-13 28-13h260" />
        <path d="M-90 552h302q100 0 162-65l204-204q5-5 13-5h255" />
      </g>
      <path
        className="v3-path-signal"
        d="M-90 474h302q60 0 102-43l204-204q29-29 68-29h260"
        pathLength="100"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <path
        className="v3-path-signal v3-path-signal--delayed"
        d="M-90 526h302q88 0 142-57l204-204q11-13 28-13h260"
        pathLength="100"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <g fill="currentColor">
        <circle cx="212" cy="448" r="3" />
        <circle cx="586" cy="224" r="3" />
        <circle cx="717" cy="278" r="3" />
      </g>
    </svg>
  );
}
