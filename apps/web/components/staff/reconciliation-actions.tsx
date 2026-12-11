'use client';

import { Field, Input } from '@carebridge/ui';
import { field, ManagementForm } from './management-action';

export function PrepareWeek({ date }: { date: string }) {
  return (
    <ManagementForm
      label="Prepare or refresh week"
      build={(form) => ({ action: 'prepare', date: field(form, 'date') })}
    >
      <Field label="Date in the finished week" id="reconciliation-date">
        <Input id="reconciliation-date" type="date" name="date" defaultValue={date} required />
      </Field>
    </ManagementForm>
  );
}

export function ReviewWeek({ id, approveEnabled }: { id: string; approveEnabled: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {approveEnabled && (
        <ManagementForm
          label="Approve and issue invoices"
          build={() => ({ action: 'approveWeek', id })}
        />
      )}
      <details className="space-y-2">
        <summary className="cursor-pointer">Reject draft</summary>
        <ManagementForm
          label="Reject reconciliation"
          build={(fields) => ({ action: 'rejectWeek', id, note: field(fields, 'note') })}
        >
          <Field label="Rejection reason" id={'reject-' + id}>
            <Input id={'reject-' + id} name="note" maxLength={300} required />
          </Field>
        </ManagementForm>
      </details>
    </div>
  );
}
