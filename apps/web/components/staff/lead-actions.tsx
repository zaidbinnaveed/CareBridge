'use client';

import { Select } from '@carebridge/ui';

import { LEAD_SOURCES, type OperationsCommand } from '@carebridge/domain';
import type { FormEvent } from 'react';
import { Field, OperationsInput } from './operations-fields';
import { ActionError, useAction } from './use-action';

type LeadIntakeProps = {
  id: string;
  contacted: boolean;
  contactEmail: string | null;
  coordinators: { id: string; name: string }[];
};
const endpoint = '/api/staff/operations';

export function NewLeadForm() {
  const { busy, error, run } = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const input = {
      action: 'createLead',
      source: values.get('source'),
      contactName: values.get('contactName'),
      contactPhone: values.get('contactPhone') || undefined,
      contactEmail: values.get('contactEmail') || undefined,
      postalCode: values.get('postalCode'),
    };
    if ((await run(endpoint, input)).ok) form.reset();
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <OperationsInput label="Contact name" name="contactName" required maxLength={120} />
        <OperationsInput label="Postal code" name="postalCode" required maxLength={16} />
        <OperationsInput label="Phone" name="contactPhone" type="tel" maxLength={40} />
        <OperationsInput label="Email" name="contactEmail" type="email" maxLength={254} />
        <Field label="Source">
          <Select name="source" defaultValue="PHONE">
            {LEAD_SOURCES.map((source) => (
              <option key={source} value={source}>
                {source.toLowerCase()}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <ActionError error={error} />
      <button className="btn btn-primary" disabled={busy}>
        Create lead
      </button>
    </form>
  );
}

export function CloseLeadForm({ id }: { id: string }) {
  const { busy, error, run } = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get('reason');
    await run(endpoint, { action: 'closeLead', id, reason });
  }
  return (
    <details className="space-y-2">
      <summary className="cursor-pointer text-sm">Close enquiry</summary>
      <form onSubmit={submit} className="space-y-2">
        <Field label="Closure reason">
          <Select name="reason" defaultValue="" required>
            <option value="" disabled>
              Select a reason
            </option>
            <option value="OUTSIDE_SERVICE_AREA">Outside service area</option>
            <option value="WITHDREW">Enquirer withdrew</option>
            <option value="OTHER">Other</option>
          </Select>
        </Field>
        <ActionError error={error} />
        <button className="btn" disabled={busy}>
          Close lead
        </button>
      </form>
    </details>
  );
}

export function LeadIntake({ id, contacted, contactEmail, coordinators }: LeadIntakeProps) {
  const { busy, error, run } = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const read = (key: string) => String(fields.get(key) ?? '');
    const input: OperationsCommand = {
      action: 'intake',
      id,
      coordinatorId: read('coordinatorId'),
      firstName: read('firstName'),
      lastName: read('lastName'),
      payerFirstName: read('payerFirstName'),
      payerLastName: read('payerLastName'),
      payerEmail: read('payerEmail'),
      addressLine1: read('addressLine1'),
      city: read('city'),
      region: read('region'),
      latitude: Number(read('latitude')),
      longitude: Number(read('longitude')),
      smsConsent: fields.has('smsConsent'),
      emailConsent: fields.has('emailConsent'),
    };
    await run(endpoint, input);
  }
  if (!contacted)
    return (
      <div className="space-y-2">
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => void run(endpoint, { action: 'contact', id })}
        >
          Record callback
        </button>
        <ActionError error={error} />
      </div>
    );
  return (
    <details className="space-y-3">
      <summary className="cursor-pointer font-medium">Screen and complete intake</summary>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <OperationsInput name="firstName" label="Member first name" required maxLength={120} />
          <OperationsInput name="lastName" label="Member last name" required maxLength={120} />
          <OperationsInput
            name="payerFirstName"
            label="Payer first name"
            required
            maxLength={120}
          />
          <OperationsInput name="payerLastName" label="Payer last name" required maxLength={120} />
          <OperationsInput
            name="payerEmail"
            label="Payer email"
            type="email"
            defaultValue={contactEmail ?? ''}
            required
          />
          <OperationsInput name="addressLine1" label="Service address" required maxLength={120} />
          <OperationsInput name="city" label="City" required maxLength={120} />
          <OperationsInput name="region" label="Region" required maxLength={120} />
          <OperationsInput
            name="latitude"
            label="Service latitude"
            type="number"
            min="-90"
            max="90"
            step="any"
            required
          />
          <OperationsInput
            name="longitude"
            label="Service longitude"
            type="number"
            min="-180"
            max="180"
            step="any"
            required
          />
          <Field label="Care Coordinator">
            <Select name="coordinatorId" required defaultValue="">
              <option value="" disabled>
                Select a coordinator
              </option>
              {coordinators.map((coordinator) => (
                <option key={coordinator.id} value={coordinator.id}>
                  {coordinator.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <label className="block">
          <input type="checkbox" name="emailConsent" /> Payer consented to email
        </label>
        <label className="block">
          <input type="checkbox" name="smsConsent" /> Payer consented to SMS
        </label>
        <ActionError error={error} />
        <button className="btn btn-primary" disabled={busy}>
          Complete intake
        </button>
      </form>
    </details>
  );
}
