import { auth, UnauthorizedError } from '@carebridge/app';
import { googleNurseSignUpSchema } from '@carebridge/domain/schemas';
import { authLimits, PENDING_MAX_AGE } from '@/server/auth-routes';
import {
  GOOGLE_SIGNUP,
  googleConfig,
  identitySchema,
  readGoogleCookie,
} from '@/server/google-auth';
import { body, handle, json } from '@/server/http';
import {
  anonymousContext,
  clearCookie,
  PENDING_COOKIE,
  readCookie,
  setCookie,
} from '@/server/principal';

export const POST = (request: Request) =>
  handle(async () => {
    const config = googleConfig();
    const identity =
      config &&
      readGoogleCookie(
        config.clientSecret,
        GOOGLE_SIGNUP,
        readCookie(request, GOOGLE_SIGNUP),
        identitySchema,
      );
    if (!identity) throw new UnauthorizedError('Start your Google application again.');
    const context = await anonymousContext(request);
    const pending = await auth.googleNurseSignUp(
      context,
      identity,
      await body(request, googleNurseSignUpSchema),
      authLimits(),
    );
    const headers = new Headers();
    headers.append('set-cookie', clearCookie(request, GOOGLE_SIGNUP));
    headers.append(
      'set-cookie',
      setCookie(request, PENDING_COOKIE.portal, pending.token, PENDING_MAX_AGE),
    );
    return json({ next: pending.next }, 201, headers);
  });
