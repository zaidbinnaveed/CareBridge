'use client';
import { cn } from '@carebridge/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function StaffNav({ links }: { links: { href: string; label: string }[] }) {
  const pathname = usePathname();
  const home = links[0]?.href;
  // The portal home (/admin, /ops) owns its detail pages, e.g. /admin/nurses/[id].
  const active = (href: string) =>
    href === home
      ? pathname === href || pathname.startsWith(`${href}/nurses/`)
      : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <nav aria-label="Staff" className="mx-auto max-w-5xl overflow-x-auto px-2">
      <ul className="flex gap-1">
        {links.map((l) => (
          <li key={l.href}>
            <Link
              href={l.href}
              aria-current={active(l.href) ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium',
                active(l.href)
                  ? 'border-primary text-fg'
                  : 'border-transparent text-muted hover:text-fg',
              )}
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
