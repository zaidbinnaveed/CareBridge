'use client';
/**
 * Geofenced clock in / out (N-4.1, N-4.3, N-4.5). The device location is read
 * only when the nurse presses the button, after we say why. If GPS drift is
 * the only thing blocking a valid clock event, the nurse can ask the care
 * coordinator for a geolocation exception.
 */
import { Alert, Button, Field, Textarea } from '@carebridge/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { WorkspaceIcon } from '@/components/workspace-icon';
import { CLOCK_BLOCK } from '@/lib/labels';

type Position = { lat: number; lng: number; accuracyM: number };
type Refusal = {
  blocks: string[];
  distanceM: number;
  missingItems?: string[];
  canRequestException: boolean;
};

function locate(): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('This device cannot share its location.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracyM: Math.round(p.coords.accuracy),
        }),
      (err) =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? 'Location permission is off. Allow location for this site in your browser settings, then try again.'
              : 'Could not read your location. Move near a window or outside and try again.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}

export function ClockFlow({
  shiftId,
  mode,
  pending,
  operational,
}: {
  shiftId: string;
  mode: 'in' | 'out' | 'done';
  pending: boolean;
  operational: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const [requested, setRequested] = useState(pending);
  const [success, setSuccess] = useState<string | null>(null);

  if (mode === 'done') {
    return <Alert tone="success">You are clocked out. This shift is finished.</Alert>;
  }
  if (!operational) {
    return <Alert tone="info">This shift is no longer assigned to you.</Alert>;
  }

  async function clock() {
    setBusy(true);
    setError(null);
    setRefusal(null);
    setLocating(true);
    let pos: Position;
    try {
      pos = await locate();
    } catch (e) {
      setBusy(false);
      setLocating(false);
      setError((e as Error).message);
      return;
    }
    setLocating(false);
    setPosition(pos);
    const r = await api<Refusal & { ok: boolean }>(`/api/nurse/shifts/${shiftId}/clock-${mode}`, {
      body: { position: pos },
    });
    setBusy(false);
    if (r.ok) {
      setSuccess(mode === 'in' ? 'You are clocked in.' : 'You are clocked out.');
      router.refresh();
      return;
    }
    if (r.status === 422 && r.data && 'blocks' in r.data) setRefusal(r.data);
    else setError(r.error.message);
  }

  async function requestException(form: FormData) {
    if (!position) return;
    setBusy(true);
    const r = await api(`/api/nurse/shifts/${shiftId}/geo-exceptions`, {
      body: {
        kind: mode === 'in' ? 'IN' : 'OUT',
        position,
        reason: String(form.get('reason') ?? ''),
      },
    });
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setRequested(true);
    setRefusal(null);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {success ? (
        <Alert tone="success" title={success}>
          <Link className="font-semibold underline" href={`/nurse/shifts/${shiftId}`}>
            Back to shift details
          </Link>
        </Alert>
      ) : null}
      {requested ? (
        <Alert tone="warning" title="Exception requested">
          Your care coordinator will review it. The clock event is recorded as pending until they
          decide.
        </Alert>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {!success && !requested ? (
        <>
          <div className="clock-location" data-locating={locating}>
            <WorkspaceIcon name="location" />
          </div>
          <p>
            We check that you are at the service address. Your location is read once, when you press
            the button, and stored with the clock event.
          </p>
          <Button block busy={busy} onClick={clock}>
            {mode === 'in' ? 'Clock in now' : 'Clock out now'}
          </Button>
          {busy && (
            <p role="status" className="text-sm text-muted">
              {locating ? 'Reading your location…' : 'Checking clock eligibility…'}
            </p>
          )}
        </>
      ) : null}

      {refusal ? (
        <Alert tone="danger" title={mode === 'in' ? 'Clock-in refused' : 'Clock-out refused'}>
          <ul className="list-disc pl-5">
            {refusal.blocks.map((b) => (
              <li key={b}>
                {CLOCK_BLOCK[b] ?? b}
                {b === 'OUTSIDE_GEOFENCE'
                  ? ` Your device is about ${refusal.distanceM} m away.`
                  : ''}
              </li>
            ))}
          </ul>
          {refusal.missingItems && refusal.missingItems.length > 0 ? (
            <p className="mt-2">
              <Link className="font-semibold underline" href={`/nurse/shifts/${shiftId}`}>
                Open the checklist
              </Link>
            </p>
          ) : null}
        </Alert>
      ) : null}

      {refusal?.canRequestException ? (
        <form
          action={requestException}
          className="space-y-3"
          aria-label="Request a geolocation exception"
        >
          <p className="font-semibold">Are you at the address but GPS says otherwise?</p>
          <Field id="reason" label="What happened" hint="For example: GPS shows the next building.">
            <Textarea id="reason" name="reason" required maxLength={500} />
          </Field>
          <Button type="submit" variant="secondary" busy={busy}>
            Request geolocation exception
          </Button>
        </form>
      ) : null}
    </div>
  );
}
