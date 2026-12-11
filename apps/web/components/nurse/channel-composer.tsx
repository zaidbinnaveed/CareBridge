'use client';
/**
 * N-3.5 + privacy boundary #2: posting an operational note. If the text
 * matches the clinical keyword list, the API answers with a soft warning
 * naming the words; the nurse edits the note or posts it anyway. Never a
 * silent block.
 */
import { channelMessageSchema } from '@carebridge/domain/schemas';
import { Alert, Button, Field, Textarea } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { api } from '@/lib/api';

export function ChannelComposer({ episodeId, endpoint }: { episodeId: string; endpoint?: string }) {
  const router = useRouter();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function post(acknowledgeWarning: boolean) {
    const parsed = channelMessageSchema.safeParse({
      body: ref.current?.value ?? '',
      acknowledgeWarning,
    });
    if (!parsed.success) return setError('Write a message first (up to 2000 characters).');
    setBusy(true);
    setError(null);
    const r = await api(endpoint ?? `/api/nurse/channels/${episodeId}/messages`, {
      body: parsed.data,
    });
    setBusy(false);
    if (r.ok) {
      if (ref.current) ref.current.value = '';
      setWarning(null);
      router.refresh();
      return;
    }
    if (r.error.code === 'CLINICAL_KEYWORD_WARNING') {
      setWarning(((r.error.details as { terms?: string[] }) ?? {}).terms ?? []);
      return;
    }
    setError(r.error.message);
  }

  return (
    <form
      className="space-y-3 rounded-xl border border-border bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void post(false);
      }}
      aria-label="Post an operational note"
    >
      <Field id="message" label="Message or handoff note">
        <Textarea id="message" ref={ref} maxLength={2000} onChange={() => setWarning(null)} />
      </Field>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {warning ? (
        <Alert tone="warning" title="This may contain clinical information">
          <p>
            It mentions: <strong>{warning.join(', ')}</strong>. The channel is for operational notes
            only; clinical details belong in the clinical record system.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => ref.current?.focus()}>
              Edit message
            </Button>
            <Button variant="danger" busy={busy} onClick={() => void post(true)}>
              Post anyway
            </Button>
          </div>
        </Alert>
      ) : (
        <Button type="submit" busy={busy}>
          Post
        </Button>
      )}
    </form>
  );
}
