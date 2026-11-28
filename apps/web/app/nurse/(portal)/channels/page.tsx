import { channel } from '@carebridge/app';
import { EmptyState, PageHeader } from '@carebridge/ui';
import Link from 'next/link';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Team channels | CareBridge Nurse' };

/** N-3.4: one team channel per episode the nurse is currently assigned to. */
export default async function ChannelsPage() {
  const ctx = await nursePage();
  const list = await channel.listMyChannels(ctx);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Team channels"
        description="Operational notes for the episodes you are assigned to."
      />
      {list.length === 0 ? (
        <EmptyState title="No open channels">
          A channel opens when you are assigned to a shift.
        </EmptyState>
      ) : null}
      <ul className="space-y-2">
        {list.map((c) => (
          <li key={c.episodeId}>
            <Link
              href={`/nurse/channels/${c.episodeId}`}
              className="flex min-h-11 items-center rounded-xl border border-border bg-surface p-4 font-semibold hover:bg-surface-2"
            >
              {c.patientLabel}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
