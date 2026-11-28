import { auth } from '@carebridge/app';
import { handle, json } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** Stop trusting one of the nurse's own devices; another nurse's answers 404. */
export const POST = (request: Request, ctx: RouteContext<'/api/nurse/devices/[id]/revoke'>) =>
  handle(async () => {
    await auth.revokeTrustedDevice(await nurseContext(request), (await ctx.params).id);
    return json({ ok: true });
  });
