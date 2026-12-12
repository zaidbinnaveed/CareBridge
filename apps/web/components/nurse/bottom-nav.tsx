'use client';
import { cn } from '@carebridge/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { WorkspaceIcon } from '@/components/workspace-icon';

const ITEMS = [
  { href: '/nurse', label: 'Home', icon: 'home' as const, match: (p: string) => p === '/nurse' },
  {
    href: '/nurse/schedule',
    label: 'Schedule',
    icon: 'calendar' as const,
    match: (p: string) => p.startsWith('/nurse/schedule') || p.startsWith('/nurse/shifts'),
  },
  {
    href: '/nurse/timesheets',
    label: 'Timesheets',
    icon: 'tasks' as const,
    match: (p: string) => p.startsWith('/nurse/timesheets'),
  },
  {
    href: '/nurse/payments',
    label: 'Pay',
    icon: 'pay' as const,
    match: (p: string) => p.startsWith('/nurse/payments'),
  },
  {
    href: '/nurse/more',
    label: 'More',
    icon: 'menu' as const,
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
      className="workspace-mobile-bar fixed inset-x-0 bottom-0 z-10 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]"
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
                <span className={cn('mb-0.5 rounded-md px-2 py-0.5', active && 'bg-primary-soft')}>
                  <WorkspaceIcon name={item.icon} />
                </span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
