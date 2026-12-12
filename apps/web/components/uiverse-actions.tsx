import type { ReactNode } from 'react';
import { Button } from '@carebridge/ui';
import { WorkspaceIcon } from './workspace-icon';

export function FlowSubmit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <Button type="submit" className="v3-form-submit" busy={busy} block>
      {children}
      {!busy && <WorkspaceIcon name="arrow" />}
    </Button>
  );
}
