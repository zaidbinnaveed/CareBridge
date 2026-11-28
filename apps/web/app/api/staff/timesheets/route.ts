import { timesheets } from '@carebridge/app';
import { TIMESHEET_STATUSES } from '@carebridge/domain';
import { z } from 'zod';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

const statuses = z.array(z.enum(TIMESHEET_STATUSES));

/** Approval queue (?status=SUBMITTED,IN_REVIEW,...). */
export const GET = (request: Request) =>
  handle(async () => {
    const service = await staffContext(request);
    const raw = new URL(request.url).searchParams.get('status');
    return timesheets.listStaffTimesheets(
      service,
      raw ? statuses.parse(raw.split(',')) : undefined,
    );
  });
