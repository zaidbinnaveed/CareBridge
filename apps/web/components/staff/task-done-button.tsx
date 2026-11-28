'use client';
import { Button } from '@carebridge/ui';
import { ActionError, useAction } from './use-action';

export function TaskDoneButton({ taskId }: { taskId: string }) {
  const { busy, error, run } = useAction();
  return (
    <div className="space-y-1">
      <ActionError error={error} />
      <Button
        variant="secondary"
        busy={busy}
        onClick={() => run(`/api/staff/tasks/${taskId}/complete`)}
      >
        Mark done
      </Button>
    </div>
  );
}
