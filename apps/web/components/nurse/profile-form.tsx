'use client';
/**
 * N-1.3: phone, email (re-verified before it takes effect) and the weekly
 * availability pattern (day of week x time window), plus message consent.
 * Validated with the shared schema before it is sent. Changing the email
 * always needs a fresh authenticator code (owner decision 2026-11-28).
 */
import { updateMeSchema } from '@carebridge/domain/schemas';
import { Alert, Button, Card, Checkbox, Field, Input, Select } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';

type Window = { day: number; from: string; to: string };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function ProfileForm(props: {
  email: string;
  pendingEmail: string | null;
  phone: string;
  availability: readonly Window[];
  emailConsent: boolean;
  smsConsent: boolean;
}) {
  const router = useRouter();
  const [windows, setWindows] = useState<Window[]>(props.availability.map((w) => ({ ...w })));
  const [emailValue, setEmailValue] = useState(props.email);
  const emailChanging = emailValue.trim().toLowerCase() !== props.email.toLowerCase();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email') ?? '').trim();
    const mfaCode = String(f.get('mfaCode') ?? '').trim();
    const input = {
      phone: String(f.get('phone') ?? '').trim(),
      availability: windows,
      emailConsent: f.get('emailConsent') === 'on',
      smsConsent: f.get('smsConsent') === 'on',
      // An empty code is left out so the server answers with its step-up prompt
      // (403 MFA_REQUIRED) instead of a bare schema error.
      ...(email && email.toLowerCase() !== props.email.toLowerCase()
        ? { email, ...(mfaCode ? { mfaCode } : {}) }
        : {}),
    };
    const parsed = updateMeSchema.safeParse(input);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      setMessage({
        tone: 'danger',
        text: `${first?.path.join(' ') || 'Input'}: ${first?.message ?? 'invalid'}`,
      });
      return;
    }
    setBusy(true);
    const r = await api('/api/nurse/me', { method: 'PATCH', body: parsed.data });
    setBusy(false);
    if (!r.ok) return setMessage({ tone: 'danger', text: r.error.message });
    setEmailValue(props.email);
    setMessage({
      tone: 'success',
      text:
        'email' in parsed.data
          ? 'Saved. We sent a link to your new email address; it takes effect once you open it.'
          : 'Saved.',
    });
    router.refresh();
  }

  const update = (i: number, patch: Partial<Window>) =>
    setWindows(windows.map((w, j) => (j === i ? { ...w, ...patch } : w)));

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Card aria-labelledby="contact-heading" className="space-y-3">
        <h2 id="contact-heading" className="text-lg font-semibold">
          Contact details
        </h2>
        <Field
          id="email"
          label="Email"
          hint={
            props.pendingEmail
              ? `Waiting for you to confirm ${props.pendingEmail}.`
              : 'A change is confirmed by email first.'
          }
        >
          <Input
            id="email"
            name="email"
            type="email"
            value={emailValue}
            onChange={(e) => setEmailValue(e.target.value)}
            autoComplete="email"
            hasHint
          />
        </Field>
        {emailChanging ? (
          <Field
            id="mfaCode"
            label="6-digit code from your authenticator app"
            hint="Needed to change your email."
          >
            <Input
              id="mfaCode"
              name="mfaCode"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              hasHint
            />
          </Field>
        ) : null}
        <Field id="phone" label="Mobile phone">
          <Input id="phone" name="phone" type="tel" defaultValue={props.phone} autoComplete="tel" />
        </Field>
        <fieldset>
          <legend className="font-medium">Alerts</legend>
          <Checkbox
            name="emailConsent"
            defaultChecked={props.emailConsent}
            label="Email me alerts"
          />
          <Checkbox name="smsConsent" defaultChecked={props.smsConsent} label="Text me alerts" />
        </fieldset>
      </Card>

      <Card aria-labelledby="availability-heading" className="space-y-3">
        <h2 id="availability-heading" className="text-lg font-semibold">
          Weekly availability
        </h2>
        {windows.length === 0 ? <p className="text-muted">No availability set.</p> : null}
        <ul className="space-y-3">
          {windows.map((w, i) => (
            <li
              key={i}
              className="grid grid-cols-1 gap-2 rounded-lg border border-border p-3 sm:grid-cols-4 sm:items-end"
            >
              <Field id={`day-${i}`} label="Day">
                <Select
                  id={`day-${i}`}
                  value={w.day}
                  onChange={(e) => update(i, { day: Number(e.target.value) })}
                >
                  {DAYS.map((d, n) => (
                    <option key={d} value={n + 1}>
                      {d}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id={`from-${i}`} label="From">
                <Input
                  id={`from-${i}`}
                  type="time"
                  value={w.from}
                  onChange={(e) => update(i, { from: e.target.value })}
                />
              </Field>
              <Field id={`to-${i}`} label="To">
                <Input
                  id={`to-${i}`}
                  type="time"
                  value={w.to}
                  onChange={(e) => update(i, { to: e.target.value })}
                />
              </Field>
              <Button
                variant="ghost"
                aria-label={`Remove ${DAYS[w.day - 1]} ${w.from} to ${w.to}`}
                onClick={() => setWindows(windows.filter((_, j) => j !== i))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
        <Button
          variant="secondary"
          onClick={() => setWindows([...windows, { day: 1, from: '08:00', to: '20:00' }])}
        >
          Add a time window
        </Button>
      </Card>

      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <Button type="submit" block busy={busy}>
        Save changes
      </Button>
    </form>
  );
}
