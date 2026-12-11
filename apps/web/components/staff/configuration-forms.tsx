'use client';

import { Field, Input, Select, Textarea } from '@carebridge/ui';
import { useId } from 'react';
import { cents, field, ManagementForm } from './management-action';

function TextField({
  name,
  label,
  type = 'text',
  value,
  required = true,
}: {
  name: string;
  label: string;
  type?: string;
  value?: string | number | undefined;
  required?: boolean;
}) {
  const id = useId();
  return (
    <Field id={id} label={label}>
      <Input
        id={id}
        name={name}
        type={type}
        defaultValue={value}
        step={type === 'number' ? '0.01' : undefined}
        required={required}
      />
    </Field>
  );
}

export function RateForm({
  tableId,
  currency,
  date,
  hourly,
  metered,
}: {
  tableId: string | null;
  currency: string | null;
  date: string;
  hourly?: { RN: number; LPN: number; CNA: number } | undefined;
  metered?: number | undefined;
}) {
  return (
    <ManagementForm
      label="Propose rate version"
      build={(form) => ({
        action: 'propose',
        change: {
          kind: 'rate',
          tableId,
          effectiveOn: field(form, 'effectiveOn'),
          hourly: { RN: cents(form, 'RN'), LPN: cents(form, 'LPN'), CNA: cents(form, 'CNA') },
          meteredUnitCents: cents(form, 'metered'),
        },
      })}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField name="effectiveOn" label="Effective date" type="date" value={date} />
        {(['RN', 'LPN', 'CNA'] as const).map((tier) => (
          <TextField
            key={tier}
            name={tier}
            label={tier + ' hourly rate (' + (currency ?? 'currency unset') + ')'}
            type="number"
            value={hourly ? hourly[tier] / 100 : undefined}
          />
        ))}
        <TextField
          name="metered"
          label="Metered unit price"
          type="number"
          value={metered === undefined ? undefined : metered / 100}
        />
      </div>
    </ManagementForm>
  );
}

export function BandForm({
  row,
}: {
  row: { band: string; label: string; description: string; sortOrder: number };
}) {
  return (
    <ManagementForm
      label="Save complexity band"
      build={(form) => ({
        action: 'propose',
        change: {
          kind: 'band',
          band: row.band,
          label: field(form, 'label'),
          description: field(form, 'description'),
          sortOrder: Number(field(form, 'sortOrder')),
        },
      })}
    >
      <TextField name="label" label="Band label" value={row.label} />
      <TextField name="description" label="Operational description" value={row.description} />
      <TextField name="sortOrder" label="Display order" type="number" value={row.sortOrder} />
    </ManagementForm>
  );
}

const hhmm = (minute: number | null) =>
  minute === null
    ? ''
    : String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
function minutes(text: string) {
  if (!text) return null;
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(text)) {
    throw new Error('Enter time as HH:MM, with 24:00 for midnight');
  }
  const [hours, mins] = text.split(':').map(Number);
  return (hours ?? 0) * 60 + (mins ?? 0);
}

export function HoursForm({
  row,
}: {
  row: {
    dayOfWeek: number;
    isOpen: boolean;
    opensAtMin: number | null;
    closesAtMin: number | null;
  };
}) {
  return (
    <ManagementForm
      label="Save callback hours"
      build={(form) => ({
        action: 'propose',
        change: {
          kind: 'hours',
          dayOfWeek: row.dayOfWeek,
          opensAtMin: minutes(field(form, 'opens')),
          closesAtMin: minutes(field(form, 'closes')),
        },
      })}
    >
      <p className="text-sm text-muted">
        Clear both times to mark the day closed. Use 24:00 for midnight.
      </p>
      <TextField
        name="opens"
        label="Opening time (HH:MM)"
        value={row.isOpen ? hhmm(row.opensAtMin) : ''}
        required={false}
      />
      <TextField
        name="closes"
        label="Closing time (HH:MM)"
        value={row.isOpen ? hhmm(row.closesAtMin) : ''}
        required={false}
      />
    </ManagementForm>
  );
}

export function HolidayForm({ row }: { row?: { date: string; region: string; name: string } }) {
  return (
    <ManagementForm
      label={row ? 'Propose holiday change' : 'Propose holiday'}
      build={(form) => ({
        action: 'propose',
        change: {
          kind: 'holiday',
          date: field(form, 'date'),
          region: field(form, 'region'),
          name: field(form, 'name'),
          remove: form.has('remove'),
        },
      })}
    >
      <TextField name="date" label="Holiday date" type="date" value={row?.date} />
      <TextField name="region" label="Calendar region" value={row?.region} />
      <TextField name="name" label="Holiday name" value={row?.name} />
      {row && (
        <label className="block">
          <input name="remove" type="checkbox" /> Remove this holiday
        </label>
      )}
    </ManagementForm>
  );
}

export function CoverageForm({
  postalCode,
  active = true,
}: {
  postalCode?: string;
  active?: boolean;
}) {
  const id = useId();
  return (
    <ManagementForm
      label="Save service coverage"
      build={(form) => ({
        action: 'propose',
        change: {
          kind: 'coverage',
          postalCode: field(form, 'postalCode'),
          active: field(form, 'active') === 'yes',
        },
      })}
    >
      <TextField name="postalCode" label="Postal code" value={postalCode} />
      <Field label="Coverage status" id={id}>
        <Select id={id} name="active" defaultValue={active ? 'yes' : 'no'}>
          <option value="yes">Active</option>
          <option value="no">Inactive</option>
        </Select>
      </Field>
    </ManagementForm>
  );
}

export function SettingForm({
  name,
  description,
  value,
}: {
  name: string;
  description: string;
  value: unknown;
}) {
  const id = useId();
  return (
    <ManagementForm
      label="Save setting"
      build={(form) => ({
        action: 'propose',
        change: { kind: 'setting', key: name, value: JSON.parse(field(form, 'value')) as unknown },
      })}
    >
      <Field label={description} id={id}>
        <Textarea id={id} name="value" defaultValue={JSON.stringify(value)} required />
      </Field>
    </ManagementForm>
  );
}

export function ReviewConfiguration({
  id,
  canReview,
  canWithdraw,
}: {
  id: string;
  canReview: boolean;
  canWithdraw: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      {canReview && (
        <>
          <ManagementForm
            label="Approve and apply"
            build={() => ({ action: 'reviewChange', id, approve: true })}
          />
          <details className="space-y-2">
            <summary className="cursor-pointer">Reject proposal</summary>
            <ManagementForm
              label="Reject configuration change"
              build={(form) => ({
                action: 'reviewChange',
                id,
                approve: false,
                note: field(form, 'note'),
              })}
            >
              <TextField name="note" label="Review note" />
            </ManagementForm>
          </details>
        </>
      )}
      {canWithdraw && (
        <ManagementForm
          label="Withdraw proposal"
          build={() => ({ action: 'withdrawChange', id })}
        />
      )}
    </div>
  );
}
