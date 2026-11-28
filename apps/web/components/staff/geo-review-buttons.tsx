'use client';
import { Button } from '@carebridge/ui';
import { ActionError, useAction } from './use-action';

export function GeoReviewButtons({ id }: { id: string }) {
  const { busy, error, run } = useAction();
  const review = (decision: 'APPROVED' | 'REJECTED') =>
    run(`/api/staff/geo-exceptions/${id}/review`, { decision });
  return (
    <div className="space-y-2">
      <ActionError error={error} />
      <div className="flex flex-wrap gap-2">
        <Button busy={busy} onClick={() => review('APPROVED')}>
          Approve
        </Button>
        <Button variant="danger" busy={busy} onClick={() => review('REJECTED')}>
          Reject
        </Button>
      </div>
    </div>
  );
}
