import { handle } from '@/server/http';
import { getApp } from '@/server/runtime';
import { requireTestMode } from '@/server/test-hooks';

/** AUTOMATED TESTS ONLY: emails the fake messenger "sent" to one address. */
export const GET = (request: Request) =>
  handle(async () => {
    requireTestMode();
    const to = new URL(request.url).searchParams.get('to') ?? '';
    const fakes = (await getApp()).deps.fakes;
    return (fakes?.messaging.emailOutbox ?? [])
      .filter((m) => m.to === to)
      .map((m) => ({ subject: m.subject, text: m.text, sentAt: m.sentAt.toISOString() }));
  });
