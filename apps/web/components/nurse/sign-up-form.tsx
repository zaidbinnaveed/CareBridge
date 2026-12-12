'use client';
import {
  email as emailSchema,
  googleNurseSignUpSchema,
  nurseSignUpSchema,
} from '@carebridge/domain/schemas';
import { Alert, Button, Field, Input, Select } from '@carebridge/ui';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FlowSubmit } from '@/components/uiverse-actions';
import { api, fieldError } from '@/lib/api';
import { SignupPasswordField } from './signup-password-field';

const PAKISTAN_DIAL_CODE = '+92';
const EMAIL_ERROR = 'Enter a valid email address.';

function normalizePhone(value: string) {
  const number = value.trim();
  if (number.startsWith('+')) return number;
  if (number.startsWith('00')) return '+' + number.slice(2);
  const national = number.replace(/[ ()-]/g, '').replace(/^0/, '');
  return /^3\d{9}$/.test(national) ? PAKISTAN_DIAL_CODE + national : '';
}

/** Applicant sign-up; validated with the same Zod schema as the API. */
export function SignUpForm({
  localInbox = false,
  googleEmail,
}: {
  localInbox?: boolean;
  googleEmail?: string | undefined;
}) {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [explicitDialCode, setExplicitDialCode] = useState(false);
  const [emailConsent, setEmailConsent] = useState(false);
  const [smsConsent, setSmsConsent] = useState(false);

  function validateEmail(value: string) {
    setErrors((current) => ({
      ...current,
      email: emailSchema.safeParse(value).success ? '' : EMAIL_ERROR,
    }));
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFailure(null);
    const f = new FormData(e.currentTarget);
    const input = {
      legalName: String(f.get('legalName') ?? ''),
      phone: normalizePhone(String(f.get('phone') ?? '')),
      roleTier: String(f.get('roleTier') ?? ''),
      emailConsent,
      smsConsent,
    };
    const email = String(f.get('email') ?? '');
    const parsed = googleEmail
      ? googleNurseSignUpSchema.safeParse(input)
      : nurseSignUpSchema.safeParse({ ...input, email, password: String(f.get('password') ?? '') });
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(
          parsed.error.issues.map((issue) => {
            const field = String(issue.path[0]);
            const message =
              field === 'email'
                ? EMAIL_ERROR
                : field === 'phone'
                  ? 'Enter a Pakistani mobile number or include your international calling code.'
                  : issue.message;
            return [field, message];
          }),
        ),
      );
      return;
    }
    setErrors({});
    setBusy(true);
    const r = await api(googleEmail ? '/api/auth/google/signup' : '/api/auth/sign-up', {
      body: parsed.data,
    });
    setBusy(false);
    if (!r.ok) {
      const emailError = fieldError(r.error, 'email');
      if (emailError) setErrors({ email: EMAIL_ERROR });
      else setFailure(r.error.message);
      return;
    }
    if (googleEmail) {
      router.replace('/auth/google?portal=nurse&step=MFA_ENROL');
      return;
    }
    setDone(email.trim().toLowerCase());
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
      <Field id="legalName" label="Legal name" required error={errors.legalName ?? null}>
        <Input
          id="legalName"
          name="legalName"
          autoComplete="name"
          required
          hasError={!!errors.legalName}
        />
      </Field>
      <Field id="email" label="Email" required error={errors.email ?? null}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={googleEmail}
          readOnly={Boolean(googleEmail)}
          required
          hasError={!!errors.email}
          onBlur={(event) => {
            if (!googleEmail && event.currentTarget.value) validateEmail(event.currentTarget.value);
          }}
          onChange={(event) => {
            if (errors.email) validateEmail(event.currentTarget.value);
          }}
        />
      </Field>
      <Field
        id="phone"
        label="Mobile phone"
        required
        hint="For a number outside Pakistan, include its international calling code."
        error={errors.phone ?? null}
      >
        <div className="relative">
          {!explicitDialCode && (
            <span
              className="pointer-events-none absolute inset-y-0 left-0 flex items-center gap-2 px-3 text-sm font-bold"
              aria-hidden="true"
            >
              <Image
                src="/brand/pakistan-flag.png"
                width={20}
                height={14}
                alt=""
                className="rounded-xs"
              />
              <span className="border-r border-border pr-2">{PAKISTAN_DIAL_CODE}</span>
            </span>
          )}
          <Input
            id="phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            required
            placeholder="300 1234567"
            className={explicitDialCode ? undefined : 'pl-24'}
            hasHint
            hasError={!!errors.phone}
            onChange={(event) =>
              setExplicitDialCode(/^(?:\+|00)/.test(event.currentTarget.value.trim()))
            }
          />
        </div>
      </Field>
      <Field id="roleTier" label="Role" required error={errors.roleTier ?? null}>
        <Select
          id="roleTier"
          name="roleTier"
          defaultValue=""
          required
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
      {!googleEmail && (
        <SignupPasswordField
          error={errors.password ?? null}
          onEdit={() => {
            if (errors.password) setErrors((current) => ({ ...current, password: '' }));
          }}
        />
      )}
      <fieldset className="space-y-2">
        <legend className="font-semibold">Alerts about your credentials</legend>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={emailConsent ? 'primary' : 'secondary'}
            aria-pressed={emailConsent}
            onClick={() => setEmailConsent((value) => !value)}
          >
            Email me
          </Button>
          <Button
            variant={smsConsent ? 'primary' : 'secondary'}
            aria-pressed={smsConsent}
            onClick={() => setSmsConsent((value) => !value)}
          >
            Text me
          </Button>
        </div>
      </fieldset>
      <FlowSubmit busy={busy}>Create account</FlowSubmit>
    </form>
  );
}
