'use client';
/**
 * N-5.1 / N-5.4: the nurse splits the clocked time into clinical and
 * non-clinical minutes (the total must stay equal to the clocked time) and
 * submits. Validated with the shared schema before it is sent.
 */
import { updateTimesheetSchema } from '@carebridge/domain/schemas';
import { Alert, Button, Card, Checkbox, Field, Input } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { formatMinutes } from '@/lib/format';

export function TimesheetEditor(props: {
  id: string;
  clinicalMinutes: number;
  nonClinicalMinutes: number;
  surchargeTags: readonly string[];
  canSubmit: boolean;
}) {
  const router = useRouter();
  const total = props.clinicalMinutes + props.nonClinicalMinutes;
  const [clinical, setClinical] = useState(props.clinicalMinutes);
  const [tags, setTags] = useState<string[]>([...props.surchargeTags]);
  const [busy, setBusy] = useState<'save' | 'submit' | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const nonClinical = total - clinical;

  async function save(): Promise<boolean> {
    const parsed = updateTimesheetSchema.safeParse({
      clinicalMinutes: clinical,
      nonClinicalMinutes: nonClinical,
      surchargeTags: tags,
    });
    if (!parsed.success || nonClinical < 0) {
      setMessage({ tone: 'danger', text: 'Clinical minutes must be between 0 and the total.' });
      return false;
    }
    const r = await api(`/api/nurse/timesheets/${props.id}`, {
      method: 'PATCH',
      body: parsed.data,
    });
    if (!r.ok) {
      setMessage({ tone: 'danger', text: r.error.message });
      return false;
    }
    return true;
  }

  return (
    <Card aria-labelledby="edit-heading">
      <h2 id="edit-heading" className="text-lg font-semibold">
        Clinical or non-clinical
      </h2>
      <p className="text-sm text-muted">
        Clocked time: {formatMinutes(total)}. Move minutes between the two types.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field id="clinical" label="Clinical minutes">
          <Input
            id="clinical"
            type="number"
            inputMode="numeric"
            min={0}
            max={total}
            value={clinical}
            onChange={(e) => setClinical(Math.max(0, Math.min(total, Number(e.target.value) || 0)))}
          />
        </Field>
        <Field id="non-clinical" label="Non-clinical minutes">
          <Input
            id="non-clinical"
            type="number"
            value={nonClinical}
            readOnly
            aria-readonly="true"
          />
        </Field>
      </div>
      <fieldset className="mt-3">
        <legend className="font-medium">Surcharges</legend>
        {(['HOLIDAY', 'RUSH'] as const).map((tag) => (
          <Checkbox
            key={tag}
            label={tag === 'HOLIDAY' ? 'Holiday shift' : 'Rush (short-notice) shift'}
            checked={tags.includes(tag)}
            onChange={(e) =>
              setTags(e.target.checked ? [...tags, tag] : tags.filter((t) => t !== tag))
            }
          />
        ))}
      </fieldset>
      {message ? (
        <div className="mt-3">
          <Alert tone={message.tone}>{message.text}</Alert>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          busy={busy === 'save'}
          onClick={async () => {
            setBusy('save');
            const ok = await save();
            setBusy(null);
            if (ok) {
              setMessage({ tone: 'success', text: 'Saved.' });
              router.refresh();
            }
          }}
        >
          Save
        </Button>
        {props.canSubmit ? (
          <Button
            busy={busy === 'submit'}
            onClick={async () => {
              setBusy('submit');
              const ok = await save();
              if (!ok) return setBusy(null);
              const r = await api(`/api/nurse/timesheets/${props.id}/submit`, { method: 'POST' });
              setBusy(null);
              if (!r.ok) return setMessage({ tone: 'danger', text: r.error.message });
              setMessage({ tone: 'success', text: 'Submitted for approval.' });
              router.refresh();
            }}
          >
            Submit timesheet
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
