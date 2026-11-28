import { auth } from '@carebridge/app';
import { nurseSignUpSchema } from '@carebridge/domain/schemas';
import { authLimits } from '@/server/auth-routes';
import { body, handle, json } from '@/server/http';
import { anonymousContext } from '@/server/principal';

/** Applicant sign-up (acceptance criterion 1). Same answer whether or not the email exists. */
export const POST = (request: Request) =>
  handle(async () => {
    const service = await anonymousContext(request);
    const input = await body(request, nurseSignUpSchema);
    return json(await auth.nurseSignUp(service, input, authLimits()), 202);
  });
