'use client';
/** Executive actions on one nurse: credential and tax-form review, hourly rate, stage decisions. */
import { CREDENTIAL_TYPES, type CredentialType, type NurseStage } from '@carebridge/domain';
import { Alert, Button, Checkbox, Field, Input, Select, Textarea } from '@carebridge/ui';
import { useState } from 'react';
import { CREDENTIAL_TYPE, NURSE_STAGE, labelOf } from '@/lib/labels';
import { ActionError, useAction } from './use-action';

function ReviewButtons({
  path,
  verifyLabel,
  rejectLabel,
  canVerify,
  canReject,
  idPrefix,
}: {
  path: string;
  verifyLabel: string;
  rejectLabel: string;
  canVerify: boolean;
  canReject: boolean;
  idPrefix: string;
}) {
  const { busy, error, run } = useAction();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <div className="space-y-2">
      <ActionError error={error} />
      <div className="flex flex-wrap gap-2">
        {canVerify ? (
          <Button busy={busy} onClick={() => run(path, { decision: 'VERIFY' })}>
            {verifyLabel}
          </Button>
        ) : null}
        {canReject ? (
          <Button
            variant="secondary"
            onClick={() => setRejecting((v) => !v)}
            aria-expanded={rejecting}
          >
            {rejectLabel}
          </Button>
        ) : null}
      </div>
      {rejecting ? (
        <div className="space-y-2">
          <Field id={`${idPrefix}-reason`} label="Rejection reason">
            <Textarea
              id={`${idPrefix}-reason`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <Button
            variant="danger"
            busy={busy}
            disabled={reason.trim() === ''}
            onClick={async () => {
              const r = await run(path, { decision: 'REJECT', rejectionReason: reason.trim() });
              if (r.ok) {
                setRejecting(false);
                setReason('');
              }
            }}
          >
            Confirm rejection
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function CredentialReview({
  nurseId,
  type,
  canVerify,
  canReject,
}: {
  nurseId: string;
  type: CredentialType;
  canVerify: boolean;
  canReject: boolean;
}) {
  if (!canVerify && !canReject) return null;
  return (
    <ReviewButtons
      path={`/api/staff/nurses/${nurseId}/credentials/${type.toLowerCase()}/review`}
      verifyLabel="Verify"
      rejectLabel="Reject"
      canVerify={canVerify}
      canReject={canReject}
      idPrefix={`cred-${type}`}
    />
  );
}

export function TaxFormReview({ nurseId }: { nurseId: string }) {
  return (
    <ReviewButtons
      path={`/api/staff/nurses/${nurseId}/tax-forms/review`}
      verifyLabel="Verify tax forms"
      rejectLabel="Reject tax forms"
      canVerify
      canReject
      idPrefix="tax"
    />
  );
}

export function HourlyRateForm({ nurseId, current }: { nurseId: string; current: number | null }) {
  const { busy, error, run } = useAction();
  const [value, setValue] = useState(current === null ? '' : String(current));
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaved(false);
        const r = await run(`/api/staff/nurses/${nurseId}/hourly-rate`, {
          hourlyRateCents: Number(value),
        });
        if (r.ok) setSaved(true);
      }}
    >
      <ActionError error={error} />
      {saved ? <Alert tone="success">Rate saved.</Alert> : null}
      <Field id="hourly-rate" label="Hourly rate (cents)" hint="Integer cents, e.g. 5500.">
        <Input
          id="hourly-rate"
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          hasHint
        />
      </Field>
      <Button type="submit" busy={busy} disabled={!/^\d+$/.test(value) || Number(value) <= 0}>
        Save rate
      </Button>
    </form>
  );
}

const HOLDABLE: readonly NurseStage[] = [
  'APPLIED',
  'CREDENTIALING',
  'CONTRACT_SENT',
  'BENCH_APPROVED',
];

export function StageDecisions({ nurseId, stage }: { nurseId: string; stage: NurseStage }) {
  const { busy, error, run } = useAction();
  const [reason, setReason] = useState('');
  const [reverify, setReverify] = useState<CredentialType[]>([]);
  const [result, setResult] = useState<string | null>(null);

  async function act(
    action: 'EXEC_HOLD' | 'EXEC_INACTIVATE' | 'EXEC_LIFT_HOLD' | 'EXEC_REACTIVATE',
  ) {
    setResult(null);
    const r = await run<{ stage: NurseStage; pending: string[] }>(
      `/api/staff/nurses/${nurseId}/stage`,
      {
        action,
        reason: reason.trim(),
        ...(action === 'EXEC_LIFT_HOLD' ? { reverify } : {}),
      },
    );
    if (r.ok) {
      const now = labelOf(NURSE_STAGE, r.data.stage).label;
      setResult(
        r.data.pending.length > 0
          ? `Stage is ${now}. The lift is pending until: ${r.data.pending.join('; ')}`
          : `Stage is now ${now}.`,
      );
      setReason('');
    }
  }

  const noReason = reason.trim() === '';
  return (
    <div className="space-y-3">
      <ActionError error={error} />
      {result ? <Alert tone="info">{result}</Alert> : null}
      <Field id="stage-reason" label="Reason" hint="Required; recorded in the audit log.">
        <Textarea id="stage-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {stage === 'BENCH_HOLD' ? (
        <fieldset className="space-y-1">
          <legend className="font-medium">Credentials to re-verify before the lift</legend>
          {CREDENTIAL_TYPES.map((t) => (
            <Checkbox
              key={t}
              label={`Re-verify ${CREDENTIAL_TYPE[t]}`}
              checked={reverify.includes(t)}
              onChange={(e) =>
                setReverify((cur) => (e.target.checked ? [...cur, t] : cur.filter((x) => x !== t)))
              }
            />
          ))}
        </fieldset>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {HOLDABLE.includes(stage) ? (
          <Button
            variant="secondary"
            busy={busy}
            disabled={noReason}
            onClick={() => act('EXEC_HOLD')}
          >
            Force Bench Hold
          </Button>
        ) : null}
        {stage !== 'INACTIVE' ? (
          <Button
            variant="danger"
            busy={busy}
            disabled={noReason}
            onClick={() => act('EXEC_INACTIVATE')}
          >
            Force Inactive
          </Button>
        ) : null}
        {stage === 'BENCH_HOLD' ? (
          <Button busy={busy} disabled={noReason} onClick={() => act('EXEC_LIFT_HOLD')}>
            Lift hold
          </Button>
        ) : null}
        {stage === 'INACTIVE' ? (
          <Button busy={busy} disabled={noReason} onClick={() => act('EXEC_REACTIVATE')}>
            Reactivate
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function NurseTagsForm({
  nurseId,
  zoneId,
  languages,
  zones,
}: {
  nurseId: string;
  zoneId: string | null;
  languages: readonly string[];
  zones: readonly { id: string; name: string }[];
}) {
  const { busy, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setSaved(false);
        void run(`/api/staff/nurses/${nurseId}/tags`, {
          zoneId: String(form.get('zone') ?? '') || null,
          languages: String(form.get('languages') ?? '')
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean),
        }).then((result) => setSaved(result.ok));
      }}
    >
      <ActionError error={error} />
      {saved ? (
        <p role="status" className="text-sm font-semibold text-success">
          Scheduling tags saved.
        </p>
      ) : null}
      <Field id="nurse-zone" label="Zone">
        <Select id="nurse-zone" name="zone" defaultValue={zoneId ?? ''}>
          <option value="">Unassigned</option>
          {zones.map((zone) => (
            <option key={zone.id} value={zone.id}>
              {zone.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field id="nurse-languages" label="Languages" hint="Separate languages with commas.">
        <Input id="nurse-languages" name="languages" defaultValue={languages.join(', ')} hasHint />
      </Field>
      <Button type="submit" busy={busy}>
        Save scheduling tags
      </Button>
    </form>
  );
}
