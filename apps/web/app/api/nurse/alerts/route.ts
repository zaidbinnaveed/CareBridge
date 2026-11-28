import { onboarding } from '@carebridge/app';
import { handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-2.3, N-2.4: expiry and status alerts. */
export const GET = (request: Request) =>
  handle(async () => onboarding.getAlerts(await nurseContext(request)));
