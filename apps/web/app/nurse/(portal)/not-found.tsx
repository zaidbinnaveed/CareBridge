import { EmptyState } from '@carebridge/ui';
import Link from 'next/link';

export default function NurseNotFound() {
  return (
    <EmptyState title="Not found">
      This item does not exist or is not assigned to you.{' '}
      <Link href="/nurse" className="font-semibold text-primary underline">
        Back to home
      </Link>
    </EmptyState>
  );
}
