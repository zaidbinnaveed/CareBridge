import { Card } from '@carebridge/ui';
import type { ReactNode } from 'react';
import { WorkspaceIcon } from '../workspace-icon';

export function FinancialSummary({
  children,
  labelledBy,
}: {
  children: ReactNode;
  labelledBy: string;
}) {
  return (
    <Card className="v3-financial-summary" data-component="CB-U06" aria-labelledby={labelledBy}>
      {children}
    </Card>
  );
}

export function WorkflowTimeline({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ol className="v3-timeline" aria-label={label} data-component="CB-U08">
      {children}
    </ol>
  );
}

export function WorkflowStep({
  children,
  completed = false,
  marker,
}: {
  children: ReactNode;
  completed?: boolean;
  marker?: number;
}) {
  return (
    <li className="v3-timeline-step" data-complete={completed}>
      <span className="v3-timeline-marker" aria-hidden="true">
        {completed ? (
          <svg viewBox="0 0 20 20" width="16" height="16">
            <path d="m4 10 4 4 8-8" pathLength="1" />
          </svg>
        ) : (
          (marker ?? '·')
        )}
      </span>
      <div>{children}</div>
    </li>
  );
}

export function DocumentPanel({
  children,
  dragging,
  busy,
}: {
  children: ReactNode;
  dragging: boolean;
  busy: boolean;
}) {
  return (
    <>
      <div className="v3-upload-panel" data-component="CB-U07" data-dragging={dragging}>
        <span className="v3-upload-icon">
          <WorkspaceIcon name="tasks" />
        </span>
        <div>{children}</div>
      </div>
      {busy && <progress className="cb-progress" aria-label="Uploading document" />}
    </>
  );
}
