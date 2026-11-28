import { onboarding } from '@carebridge/app';
import { updateMeSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-1.2, N-1.4: own profile. */
export const GET = (request: Request) =>
  handle(async () => onboarding.getMe(await nurseContext(request)));

/** N-1.3: phone, availability, consent; an email change waits for verification. */
export const PATCH = (request: Request) =>
  handle(async () =>
    onboarding.updateMe(await nurseContext(request), await body(request, updateMeSchema)),
  );
