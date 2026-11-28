import { tasks } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** Ops tasks (?open=0 for all, ?mine=1 for the caller's own). */
export const GET = (request: Request) =>
  handle(async () => {
    const service = await staffContext(request);
    const q = new URL(request.url).searchParams;
    return tasks.listTasks(service, { open: q.get('open') !== '0', mine: q.get('mine') === '1' });
  });
