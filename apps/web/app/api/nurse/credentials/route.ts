import { onboarding } from '@carebridge/app';
import { handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-2.1: the four-credential checklist. */
export const GET = (request: Request) =>
  handle(async () => onboarding.listMyCredentials(await nurseContext(request)));
