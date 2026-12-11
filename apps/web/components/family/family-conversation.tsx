import type { channel } from '@carebridge/app';
import { Card } from '@carebridge/ui';
import { ChannelComposer } from '@/components/nurse/channel-composer';
import { formatDateTime } from '@/lib/format';

export function FamilyConversation({
  id,
  timeZone,
  messages,
  endpoint,
}: {
  id: string;
  timeZone: string;
  messages: Awaited<ReturnType<typeof channel.getFamilyMessages>>;
  endpoint: string | null;
}) {
  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold">Family messages</h2>
      {messages.length ? (
        <ul className="space-y-3">
          {messages.map((message) => (
            <li key={message.id} className="rounded-lg border border-border p-3">
              <p className="text-sm font-medium">
                {message.from} · {formatDateTime(message.createdAt, timeZone)}
              </p>
              <p className="whitespace-pre-wrap break-words">{message.body}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No family messages yet.</p>
      )}
      {endpoint && <ChannelComposer episodeId={id} endpoint={endpoint} />}
    </Card>
  );
}
