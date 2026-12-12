'use client';

import { partnerManagementInput, type PartnerManagementInput } from '@carebridge/domain/schemas';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { OperationsInput } from '@/components/staff/operations-fields';
import { api } from '@/lib/api';

function ManagementForm({
  children,
  label,
  command,
}: {
  children?: ReactNode;
  label: string;
  command: (fields: FormData) => Record<string, unknown> | PartnerManagementInput;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = partnerManagementInput.safeParse(command(new FormData(form)));
    if (!input.success) {
      setFailed(true);
      setMessage(input.error.issues[0]?.message ?? 'Check the form fields');
      return;
    }
    setPending(true);
    setMessage('');
    const response = await api('/api/staff/partners', { body: input.data });
    setPending(false);
    setFailed(!response.ok);
    setMessage(response.ok ? 'Saved.' : response.error.message);
    if (response.ok) {
      form.reset();
      router.refresh();
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <fieldset disabled={pending} className="space-y-2">
        {children}
        <button className="btn" type="submit">
          {pending ? 'Saving…' : label}
        </button>
      </fieldset>
      {message && <p role={failed ? 'alert' : 'status'}>{message}</p>}
    </form>
  );
}

export function OrganizationForm() {
  return (
    <ManagementForm
      label="Add organization"
      command={(fields) => ({ action: 'create', name: fields.get('name') })}
    >
      <OperationsInput label="Organization name" name="name" maxLength={120} required />
    </ManagementForm>
  );
}

export function PartnerContactForm({ partnerId }: { partnerId: string }) {
  return (
    <ManagementForm
      label="Create partner account"
      command={(fields) => ({
        action: 'provision',
        partnerId,
        firstName: fields.get('firstName'),
        lastName: fields.get('lastName'),
        email: fields.get('email'),
        password: fields.get('password'),
      })}
    >
      <p className="text-sm text-muted">
        Verify the contact and share the initial password through your established contact channel.
      </p>
      <OperationsInput label="First name" name="firstName" maxLength={120} required />
      <OperationsInput label="Last name" name="lastName" maxLength={120} required />
      <OperationsInput label="Email" name="email" type="email" maxLength={254} required />
      <OperationsInput
        label="Initial password"
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={12}
        maxLength={200}
        required
      />
    </ManagementForm>
  );
}

export function PartnerStatusForm({ partnerId, active }: { partnerId: string; active: boolean }) {
  return (
    <ManagementForm
      label={active ? 'Deactivate access' : 'Activate access'}
      command={() => ({ action: 'setActive', partnerId, active: !active })}
    />
  );
}
