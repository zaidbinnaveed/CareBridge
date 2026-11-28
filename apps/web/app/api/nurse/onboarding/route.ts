import { onboarding } from '@carebridge/app';
import { handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-1.5, N-1.6: stage, outstanding steps, signing availability. */
export const GET = (request: Request) =>
  handle(async () => onboarding.getOnboarding(await nurseContext(request)));
