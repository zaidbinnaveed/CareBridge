'use client';

import { useState } from 'react';
import { Button, Card, Checkbox, Field, Input, PageHeader } from '@carebridge/ui';
import { WorkspaceShell } from '../workspace-shell';
import { WorkspaceLoading } from '../workspace-loading';
import { ArchitecturalGrid, PrimaryLink } from './brand';
import { MotionPreference } from './marketing-controls';
import {
  DocumentPanel,
  FinancialSummary,
  WorkflowStep,
  WorkflowTimeline,
} from './operations-components';
import { SearchField } from './search-field';
import { Tooltip } from './tooltip';

export function ComponentGallery() {
  const [done, setDone] = useState(false);
  const [selected, setSelected] = useState('');
  return (
    <WorkspaceShell
      portal="nurse"
      title="Component gallery"
      accountLabel="Local development"
      links={[{ href: '/dev/components', label: 'Components', icon: 'tasks' }]}
      controls={<MotionPreference />}
    >
      <PageHeader
        title="CareBridge components"
        description="Local interaction examples with illustrative content."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="relative isolate overflow-hidden bg-primary-soft space-y-4">
          <ArchitecturalGrid />
          <PrimaryLink href="/">Open the homepage</PrimaryLink>
          <Field id="gallery-email" label="Email" hint="Example field.">
            <Input id="gallery-email" type="email" hasHint required />
          </Field>
          <Field id="gallery-search" label="Search">
            <SearchField id="gallery-search" placeholder="Name" />
          </Field>
          <Checkbox
            label="Mark sample step complete"
            checked={done}
            onChange={(event) => setDone(event.currentTarget.checked)}
          />
          <MotionPreference />
        </Card>
        <div className="space-y-4">
          <FinancialSummary labelledBy="gallery-finance">
            <h2 id="gallery-finance">Payout summary example</h2>
            <p data-financial-value>No payout recorded</p>
            <footer>Illustrative content</footer>
          </FinancialSummary>
          <DocumentPanel dragging={false} busy={false}>
            <Field
              id="gallery-file"
              label="Choose a sample file"
              hint={selected || 'Local selection'}
            >
              <Input
                id="gallery-file"
                type="file"
                hasHint
                onChange={(event) => setSelected(event.currentTarget.files?.[0]?.name ?? '')}
              />
            </Field>
          </DocumentPanel>
          <WorkflowTimeline label="Example steps">
            <WorkflowStep completed={done} marker={1}>
              <p>Review sample requirement</p>
            </WorkflowStep>
            <WorkflowStep marker={2}>
              <p>Await a decision</p>
            </WorkflowStep>
          </WorkflowTimeline>
          <Tooltip text="Example contextual help">
            {(id) => (
              <Button variant="secondary" aria-describedby={id}>
                Help
              </Button>
            )}
          </Tooltip>
        </div>
      </div>
      <Card className="mt-4">
        <WorkspaceLoading variant="timesheets" />
      </Card>
    </WorkspaceShell>
  );
}
