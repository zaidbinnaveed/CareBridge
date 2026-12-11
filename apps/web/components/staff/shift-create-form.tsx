'use client';
import { Alert, Button, Checkbox, Field, Input, Select } from '@carebridge/ui';
import { useState, type FormEvent } from 'react';
import { zonedWallTimeToIso } from '@/lib/format';
import { ActionError, useAction } from './use-action';

/** New shift; times are typed in the business time zone (BR-6 checked by the server). */
export function ShiftCreateForm({
  episodes,
  timeZone,
  defaultStart,
  defaultEpisodeId,
}: {
  episodes: { id: string; label: string }[];
  timeZone: string;
  defaultStart: string;
  defaultEpisodeId?: string | undefined;
}) {
  const { busy, error, run } = useAction();
  const [created, setCreated] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreated(false);
    const f = new FormData(e.currentTarget);
    const start = String(f.get('start'));
    const hours = Number(f.get('hours'));
    if (!start || !Number.isFinite(hours)) return;
    const startsAt = zonedWallTimeToIso(start, timeZone);
    const endsAt = new Date(Date.parse(startsAt) + hours * 3_600_000).toISOString();
    const r = await run('/api/staff/shifts', {
      episodeId: f.get('episodeId'),
      roleTier: f.get('roleTier'),
      startsAt,
      endsAt,
      replacementRequired: f.get('replacementRequired') === 'on',
    });
    if (r.ok) setCreated(true);
  }

  if (episodes.length === 0)
    return <p className="text-muted">No Active episodes you coordinate.</p>;
  return (
    <form onSubmit={submit} className="space-y-3">
      <ActionError error={error} />
      {created ? <Alert tone="success">Shift created. Assign a nurse below.</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="shift-episode" label="Episode">
          <Select id="shift-episode" name="episodeId" defaultValue={defaultEpisodeId} required>
            {episodes.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="shift-role" label="Role">
          <Select id="shift-role" name="roleTier" defaultValue="RN">
            <option value="RN">RN</option>
            <option value="LPN">LPN</option>
            <option value="CNA">CNA</option>
          </Select>
        </Field>
        <Field id="shift-start" label="Start (business time)" hint={`Time zone: ${timeZone}`}>
          <Input
            id="shift-start"
            name="start"
            type="datetime-local"
            defaultValue={defaultStart}
            required
            hasHint
          />
        </Field>
        <Field id="shift-hours" label="Length (hours)" hint="8 to 16 hours (BR-6).">
          <Input
            id="shift-hours"
            name="hours"
            type="number"
            min={8}
            max={16}
            step={0.5}
            defaultValue={12}
            required
            hasHint
          />
        </Field>
      </div>
      <Checkbox name="replacementRequired" label="Relief handover required" />
      <Button type="submit" busy={busy}>
        Create shift
      </Button>
    </form>
  );
}
