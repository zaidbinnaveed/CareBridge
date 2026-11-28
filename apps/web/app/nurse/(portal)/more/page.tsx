import { PageHeader } from '@carebridge/ui';
import Link from 'next/link';

export const metadata = { title: 'More | CareBridge Nurse' };

const LINKS = [
  { href: '/nurse/profile', label: 'Profile and availability' },
  { href: '/nurse/credentials', label: 'Credentials and documents' },
  { href: '/nurse/onboarding', label: 'Onboarding checklist' },
  { href: '/nurse/channels', label: 'Team channels' },
  { href: '/nurse/status', label: 'Hold / Inactive status' },
];

export default function MorePage() {
  return (
    <div className="space-y-4">
      <PageHeader title="More" />
      <ul className="space-y-2">
        {LINKS.map((l) => (
          <li key={l.href}>
            <Link
              href={l.href}
              className="flex min-h-12 items-center rounded-xl border border-border bg-surface px-4 font-semibold hover:bg-surface-2"
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
