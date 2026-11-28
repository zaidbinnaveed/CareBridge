import { shifts } from '@carebridge/app';
import { shiftRangeSchema } from '@carebridge/domain/schemas';
import { handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-3.1: own upcoming and past shifts (?range=upcoming|past|all). */
export const GET = (request: Request) =>
  handle(async () => {
    const range = shiftRangeSchema.parse(new URL(request.url).searchParams.get('range') ?? 'all');
    return shifts.listMyShifts(await nurseContext(request), range);
  });
