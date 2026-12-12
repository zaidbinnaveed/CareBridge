'use client';
/**
 * Owner decision 2026-11-28: the nurse's trusted devices (revocable) and a
 * password change, which needs the current password and a fresh code and
 * ends every other session and every trusted device.
 */
import { changePasswordSchema } from '@carebridge/domain/schemas';
import { Alert, Button, Card, Field, Input } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';

/** Dates are formatted on the server in the business time zone, never the browser's. */
export interface DeviceView {
  readonly id: string;
  readonly label: string;
  readonly current: boolean;
  readonly lastUsed: string;
  readonly until: string;
}

export function SecuritySettings({
  devices,
  kind = 'nurse',
}: {
  devices: readonly DeviceView[];
  kind?: 'nurse' | 'family' | 'partner';
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function revoke(id: string) {
    setBusy(id);
    const r = await api(`/api/nurse/devices/${id}/revoke`, { method: 'POST' });
    setBusy(null);
    if (!r.ok) return setMessage({ tone: 'danger', text: r.error.message });
    setMessage({ tone: 'success', text: 'That device will ask for a code next time.' });
    router.refresh();
  }

  async function changePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const parsed = changePasswordSchema.safeParse({
      currentPassword: String(f.get('currentPassword') ?? ''),
      newPassword: String(f.get('newPassword') ?? ''),
      code: String(f.get('passwordCode') ?? '').trim(),
    });
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return setMessage({
        tone: 'danger',
        text: `${first?.path.join(' ') || 'Input'}: ${first?.message ?? 'invalid'}`,
      });
    }
    setBusy('password');
    const r = await api(`/api/auth/${kind}/password`, { body: parsed.data });
    setBusy(null);
    if (!r.ok) return setMessage({ tone: 'danger', text: r.error.message });
    form.reset();
    setMessage({
      tone: 'success',
      text:
        kind === 'nurse'
          ? 'Password changed. Other sign-ins have ended and no device is remembered any more.'
          : 'Password changed. Other sign-ins have ended.',
    });
    router.refresh();
  }

  return (
    <Card aria-labelledby="security-heading" className="space-y-4">
      <h2 id="security-heading" className="text-lg font-semibold">
        Sign-in and security
      </h2>
      {kind === 'nurse' && (
        <section aria-labelledby="devices-heading" className="space-y-2">
          <h3 id="devices-heading" className="font-medium">
            Remembered devices
          </h3>
          {devices.length === 0 ? (
            <p className="text-muted">
              No device skips the code. You can tick “Remember this device” when you sign in.
            </p>
          ) : (
            <ul className="space-y-2">
              {devices.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
                >
                  <div className="min-w-0">
                    <p className="break-words">
                      {d.label}
                      {d.current ? <span className="ml-1 text-muted">(this device)</span> : null}
                    </p>
                    <p className="text-sm text-muted">
                      Last used {d.lastUsed}; remembered until {d.until}
                    </p>
                  </div>
                  <Button variant="secondary" busy={busy === d.id} onClick={() => revoke(d.id)}>
                    Forget
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <form
        onSubmit={changePassword}
        className="space-y-3"
        noValidate
        aria-labelledby="password-heading"
      >
        <h3 id="password-heading" className="font-medium">
          Change password
        </h3>
        <Field id="currentPassword" label="Current password">
          <Input
            id="currentPassword"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
          />
        </Field>
        <Field id="newPassword" label="New password" hint="At least 12 characters.">
          <Input
            id="newPassword"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            hasHint
          />
        </Field>
        <Field id="passwordCode" label="6-digit code from your authenticator app">
          <Input
            id="passwordCode"
            name="passwordCode"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
          />
        </Field>
        <Button type="submit" busy={busy === 'password'}>
          Change password
        </Button>
      </form>
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
    </Card>
  );
}
