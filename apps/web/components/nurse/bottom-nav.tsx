'use client';
import { cn } from '@carebridge/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const ITEMS = [
  { href: '/nurse', label: 'Home', match: (p: string) => p === '/nurse' },
  {
    href: '/nurse/schedule',
    label: 'Schedule',
    match: (p: string) => p.startsWith('/nurse/schedule') || p.startsWith('/nurse/shifts'),
  },
  {
    href: '/nurse/timesheets',
    label: 'Timesheets',
    match: (p: string) => p.startsWith('/nurse/timesheets'),
  },
  { href: '/nurse/payments', label: 'Pay', match: (p: string) => p.startsWith('/nurse/payments') },
  {
    href: '/nurse/more',
    label: 'More',
    match: (p: string) =>
      [
        '/nurse/more',
        '/nurse/profile',
        '/nurse/credentials',
        '/nurse/onboarding',
        '/nurse/channels',
        '/nurse/status',
      ].some((x) => p.startsWith(x)),
  },
];

/** Thumb-reachable navigation for phones; the same links work with a keyboard. */
export function BottomNav() {
  const path = usePathname();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto grid max-w-2xl grid-cols-5">
        {ITEMS.map((item) => {
          const active = item.match(path);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-14 flex-col items-center justify-center text-sm font-medium',
                  active ? 'text-primary' : 'text-muted',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'mb-1 h-1 w-6 rounded-full',
                    active ? 'bg-primary' : 'bg-transparent',
                  )}
                />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
