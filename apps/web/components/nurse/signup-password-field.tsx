'use client';

import {
  SIGNUP_PASSWORD_MIN_LENGTH,
  SIGNUP_PASSWORD_REQUIREMENTS,
} from '@carebridge/domain/schemas';
import { Button, Field, Input } from '@carebridge/ui';
import { useState } from 'react';

export function SignupPasswordField({
  error,
  onEdit,
}: {
  error: string | null;
  onEdit: () => void;
}) {
  const [mode, setMode] = useState<'manual' | 'suggested'>('manual');
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const checks = SIGNUP_PASSWORD_REQUIREMENTS.map(({ id, label, met }) => ({
    id,
    label,
    met: met(value),
  }));
  const showChecks =
    mode === 'manual' && focused && value.length > 0 && checks.some(({ met }) => !met);
  const hint =
    mode === 'suggested'
      ? 'In Chrome, select the password field and choose Use strong password. If needed, right-click the field and choose Generate password.'
      : `Use at least ${SIGNUP_PASSWORD_MIN_LENGTH} characters with an uppercase letter, a number, and a special character.`;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Password options">
        <Button
          variant={mode === 'manual' ? 'primary' : 'secondary'}
          aria-pressed={mode === 'manual'}
          onClick={() => setMode('manual')}
        >
          Use my own password
        </Button>
        <Button
          variant={mode === 'suggested' ? 'primary' : 'secondary'}
          aria-pressed={mode === 'suggested'}
          onClick={() => setMode('suggested')}
        >
          Use a suggested password
        </Button>
      </div>
      <Field id="password" label="Password" required hint={hint} error={error}>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={SIGNUP_PASSWORD_MIN_LENGTH}
          maxLength={200}
          required
          hasHint
          hasError={Boolean(error)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => {
            setValue(event.currentTarget.value);
            onEdit();
          }}
        />
        {showChecks && (
          <div
            className="rounded-lg border border-border bg-surface p-3 shadow-sm"
            role="group"
            aria-label="Password requirements"
          >
            <p className="mb-2 text-sm font-bold">Password requirements</p>
            <ul className="grid gap-1 text-sm sm:grid-cols-2">
              {checks.map(({ id, label, met }) => (
                <li key={id} className="flex items-center gap-2">
                  <svg
                    viewBox="0 0 20 20"
                    width="16"
                    height="16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className={met ? 'text-success' : 'text-danger'}
                  >
                    <path d={met ? 'm4 10 4 4 8-8' : 'm5 5 10 10M15 5 5 15'} />
                  </svg>
                  <span>
                    {label}
                    <span className="sr-only"> {met ? 'met' : 'not met'}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Field>
    </div>
  );
}
