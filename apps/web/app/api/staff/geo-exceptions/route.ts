import { shifts } from '@carebridge/app';
import { GEO_EXCEPTION_STATUSES } from '@carebridge/domain';
import { z } from 'zod';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

export const GET = (request: Request) =>
  handle(async () => {
    const service = await staffContext(request);
    const raw = new URL(request.url).searchParams.get('status');
    return shifts.listGeoExceptions(
      service,
      raw ? z.enum(GEO_EXCEPTION_STATUSES).parse(raw) : undefined,
    );
  });
