'use client';
/**
 * Sign-in with mandatory MFA (N-1.1), shared by the nurse and staff portals:
 * 1. email + password, 2. first time: set up an authenticator app, 3. the
 * 6-digit code. Errors are announced to screen readers.
 * Nurses may tick "remember this device" (owner decision 2026-11-28): later
 * sign-ins on it still need the password but skip the code.
 */
import { Alert, Checkbox, Field, Input } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FlowSubmit } from '@/components/uiverse-actions';
import { api, type ApiError } from '@/lib/api';

type Step = 'password' | 'enrol' | 'code';

export function SignInForm({
  kind,
  home,
}: {
  kind: 'nurse' | 'staff' | 'family' | 'partner';
  home: string;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>('password');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [enrolment, setEnrolment] = useState<{ secret: string; otpauthUri: string } | null>(null);

  async function submitPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const r = await api<{ next: 'MFA_ENROL' | 'MFA_VERIFY' | 'SIGNED_IN' }>(
      `/api/auth/${kind}/sign-in`,
      { body: { email: form.get('email'), password: form.get('password') } },
    );
    if (!r.ok) {
      setBusy(false);
      setError(r.error);
      return;
    }
    if (r.data.next === 'SIGNED_IN') {
      // A trusted device: the password was enough.
      router.replace(home);
      router.refresh();
      return;
    }
    if (r.data.next === 'MFA_ENROL') {
      const e2 = await api<{ secret: string; otpauthUri: string }>(`/api/auth/${kind}/mfa/enrol`, {
        method: 'POST',
      });
      setBusy(false);
      if (!e2.ok) return setError(e2.error);
      setEnrolment(e2.data);
      setStep('enrol');
    } else {
      setBusy(false);
      setStep('code');
    }
  }

  async function submitCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const r = await api(`/api/auth/${kind}/mfa/verify`, {
      body: {
        code: String(form.get('code')).trim(),
        ...(kind === 'nurse' ? { rememberDevice: form.get('rememberDevice') === 'on' } : {}),
      },
    });
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      if (r.error.code === 'SESSION_EXPIRED') setStep('password');
      return;
    }
    router.replace(home);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {error ? (
        <Alert tone="danger" title="Could not sign in">
          {error.message}
        </Alert>
      ) : null}

      {step === 'password' ? (
        <form key="password-step" onSubmit={submitPassword} className="space-y-4" noValidate>
          <Field id="email" label="Email">
            <Input id="email" name="email" type="email" autoComplete="username" required />
          </Field>
          <Field id="password" label="Password">
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </Field>
          <FlowSubmit busy={busy}>Continue</FlowSubmit>
        </form>
      ) : (
        <form key="code-step" onSubmit={submitCode} className="space-y-4" noValidate>
          {step === 'enrol' && enrolment ? (
            <Alert tone="info" title="Set up two-step sign-in">
              <p>
                Add CareBridge to an authenticator app, then enter the 6-digit code it shows. On
                this phone you can{' '}
                <a className="font-semibold underline" href={enrolment.otpauthUri}>
                  open your authenticator app
                </a>
                , or type this key in by hand:
              </p>
              <p
                className="mt-2 break-all rounded bg-surface p-2 font-mono text-base"
                data-testid="mfa-secret"
              >
                {enrolment.secret}
              </p>
            </Alert>
          ) : (
            <p className="text-muted">Enter the 6-digit code from your authenticator app.</p>
          )}
          <Field id="code" label="6-digit code">
            <Input
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoFocus
            />
          </Field>
          {kind === 'nurse' ? (
            <Checkbox
              name="rememberDevice"
              label="Remember this device for 30 days (only on your own phone)"
            />
          ) : null}
          <FlowSubmit busy={busy}>Sign in</FlowSubmit>
        </form>
      )}
    </div>
  );
}
