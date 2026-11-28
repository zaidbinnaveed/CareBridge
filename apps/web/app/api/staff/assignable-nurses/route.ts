import { shifts } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** BR-1: Bench Approved nurses only (name and role tier). */
export const GET = (request: Request) =>
  handle(async () => shifts.listAssignableNurses(await staffContext(request)));
