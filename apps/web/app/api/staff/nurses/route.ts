import { staffNurses } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** Nurse stages and credential status (Clinical Exec, Ops Exec; Auditor read-only). */
export const GET = (request: Request) =>
  handle(async () => staffNurses.listNurses(await staffContext(request)));
