'use client';

import { partnerReferralInput } from '@carebridge/domain/schemas';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { OperationsInput } from '@/components/staff/operations-fields';
import { api, fieldError } from '@/lib/api';

export function ReferralForm() {
  const router = useRouter();
  const submissionId = useRef<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [code, setCode] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const parse = partnerReferralInput.safeParse({
      submissionId: (submissionId.current ??= crypto.randomUUID()),
      firstInitial: fields.get('firstInitial'),
      lastInitial: fields.get('lastInitial'),
      postalCode: fields.get('postalCode'),
      contactName: fields.get('contactName'),
      contactPhone: fields.get('contactPhone') || undefined,
      contactEmail: fields.get('contactEmail') || undefined,
    });
    setCode('');
    if (!parse.success) {
      const issue = parse.error.issues[0];
      setError(issue?.message ?? 'Check the referral fields');
      return;
    }
    setError('');
    setPending(true);
    const response = await api<{ code: string }>('/api/partner/referrals', { body: parse.data });
    setPending(false);
    if (!response.ok) {
      setError(fieldError(response.error, 'contactPhone') ?? response.error.message);
      return;
    }
    setCode(response.data.code);
    submissionId.current = null;
    form.reset();
    router.refresh();
  }

  return (
    <form className="space-y-3" onSubmit={submit}>
      <fieldset disabled={pending} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <OperationsInput label="First initial" name="firstInitial" required />
          <OperationsInput label="Last initial" name="lastInitial" required />
        </div>
        <OperationsInput
          label="Service postal code"
          name="postalCode"
          autoComplete="postal-code"
          maxLength={16}
          required
        />
        <OperationsInput
          label="Callback contact name"
          name="contactName"
          maxLength={120}
          required
        />
        <OperationsInput label="Callback phone" name="contactPhone" type="tel" maxLength={20} />
        <OperationsInput label="Callback email" name="contactEmail" type="email" maxLength={254} />
        <button className="btn btn-primary" type="submit">
          {pending ? 'Submitting…' : 'Submit referral'}
        </button>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {code && <p role="status">Referral {code} submitted.</p>}
    </form>
  );
}
