'use client';
import { nurseSignUpSchema } from '@carebridge/domain/schemas';
import { Alert, Checkbox, Field, Input, Select } from '@carebridge/ui';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { FlowSubmit } from '@/components/uiverse-actions';
import { api } from '@/lib/api';

/** Applicant sign-up; validated with the same Zod schema as the API. */
export function SignUpForm({ localInbox = false }: { localInbox?: boolean }) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const input = {
      legalName: String(f.get('legalName') ?? ''),
      displayName: String(f.get('displayName') ?? ''),
      email: String(f.get('email') ?? ''),
      phone: String(f.get('phone') ?? ''),
      roleTier: String(f.get('roleTier') ?? ''),
      password: String(f.get('password') ?? ''),
      emailConsent: f.get('emailConsent') === 'on',
      smsConsent: f.get('smsConsent') === 'on',
    };
    const parsed = nurseSignUpSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    const r = await api('/api/auth/sign-up', { body: parsed.data });
    setBusy(false);
    if (!r.ok) return setFailure(r.error.message);
    setDone(parsed.data.email);
  }

  if (done) {
    return (
      <Alert tone="success" title="Check your email">
        <p>
          If this address can register, a confirmation link will arrive at {done}. Open it, then{' '}
          <Link className="font-semibold underline" href="/nurse/sign-in">
            sign in
          </Link>
          .
        </p>
        {localInbox ? (
          <a
            href="http://127.0.0.1:8025"
            target="_blank"
            rel="noreferrer"
            className="font-semibold underline"
          >
            Open local demo inbox
          </a>
        ) : null}
      </Alert>
    );
  }

  return (
    <form onSubmit={submit} className="care-application" noValidate>
      {failure ? <Alert tone="danger">{failure}</Alert> : null}
      <Field id="legalName" label="Legal name" error={errors.legalName ?? null}>
        <Input id="legalName" name="legalName" autoComplete="name" hasError={!!errors.legalName} />
      </Field>
      <Field id="displayName" label="Name shown to the team" error={errors.displayName ?? null}>
        <Input
          id="displayName"
          name="displayName"
          autoComplete="nickname"
          hasError={!!errors.displayName}
        />
      </Field>
      <Field id="email" label="Email" error={errors.email ?? null}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          hasError={!!errors.email}
        />
      </Field>
      <Field id="phone" label="Mobile phone" error={errors.phone ?? null}>
        <Input id="phone" name="phone" type="tel" autoComplete="tel" hasError={!!errors.phone} />
      </Field>
      <Field id="roleTier" label="Role" error={errors.roleTier ?? null}>
        <Select
          id="roleTier"
          name="roleTier"
          defaultValue=""
          aria-invalid={!!errors.roleTier || undefined}
          aria-describedby={errors.roleTier ? 'roleTier-error' : undefined}
        >
          <option value="" disabled>
            Choose your role
          </option>
          <option value="RN">Registered Nurse (RN)</option>
          <option value="LPN">Licensed Practical Nurse (LPN)</option>
          <option value="CNA">Certified Nursing Assistant (CNA)</option>
        </Select>
      </Field>
      <Field
        id="password"
        label="Password"
        hint="At least 12 characters."
        error={errors.password ?? null}
      >
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          hasHint
          hasError={!!errors.password}
        />
      </Field>
      <fieldset className="space-y-1">
        <legend className="font-medium">Alerts about your credentials</legend>
        <Checkbox
          name="emailConsent"
          label="Email me (for example when a credential is about to expire)"
        />
        <Checkbox name="smsConsent" label="Text me" />
      </fieldset>
      <FlowSubmit busy={busy}>Create account</FlowSubmit>
    </form>
  );
}
