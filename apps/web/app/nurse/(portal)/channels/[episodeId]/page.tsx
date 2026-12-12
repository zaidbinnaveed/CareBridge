import { NotFoundError, channel } from '@carebridge/app';
import { Badge, EmptyState, PageHeader } from '@carebridge/ui';
import { notFound } from 'next/navigation';
import { ChannelComposer } from '@/components/nurse/channel-composer';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Team channel | CareBridge Nurse' };

/**
 * Screen 7: the episode team channel (N-3.4, N-3.5, BR-15). Operational notes
 * only; clinical keywords trigger a soft warning before posting.
 */
export default async function ChannelPage({ params }: { params: Promise<{ episodeId: string }> }) {
  const { episodeId } = await params;
  const ctx = await nursePage();
  let data: Awaited<ReturnType<typeof channel.getMyChannel>>;
  try {
    data = await channel.getMyChannel(ctx, episodeId);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const tz = 'UTC';
  return (
    <div className="space-y-4">
      <PageHeader
        title={`Team channel: ${data.patientLabel}`}
        description="Operational notes and handoffs only. Clinical details belong in the clinical record system."
      />
      <ChannelComposer episodeId={episodeId} />
      <section aria-labelledby="messages-heading">
        <h2 id="messages-heading" className="sr-only">
          Messages
        </h2>
        {data.messages.length === 0 ? <EmptyState title="No messages yet" /> : null}
        <ol className="space-y-2" aria-live="polite">
          {[...data.messages].reverse().map((m) => (
            <li
              key={m.id}
              className="channel-message rounded-xl border border-border bg-surface p-4"
            >
              <p className="text-sm text-muted">
                <span className="font-semibold text-fg">{m.author?.name ?? 'Unknown'}</span>
                {m.author?.kind === 'staff' ? ' (staff)' : ''} ·{' '}
                <time dateTime={m.createdAt}>
                  {new Intl.DateTimeFormat('en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: tz,
                  }).format(new Date(m.createdAt))}{' '}
                  UTC
                </time>
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words">{m.body}</p>
              {m.clinicalWarning ? (
                <p className="mt-1">
                  <Badge tone="warning">Posted despite the clinical-content warning</Badge>
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
