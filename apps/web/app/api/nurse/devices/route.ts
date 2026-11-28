import { auth } from '@carebridge/app';
import { handle } from '@/server/http';
import { DEVICE_COOKIE, nurseContext, readCookie } from '@/server/principal';

/** The nurse's own trusted devices (owner decision 2026-11-28). */
export const GET = (request: Request) =>
  handle(async () =>
    auth.listTrustedDevices(await nurseContext(request), readCookie(request, DEVICE_COOKIE)),
  );
