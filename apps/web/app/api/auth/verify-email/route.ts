import { emailVerification } from '@carebridge/app';
import { verifyEmailSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { anonymousContext } from '@/server/principal';

/** Single-use link from the verification email (sign-up and N-1.3 email change). */
export const POST = (request: Request) =>
  handle(async () => {
    const service = await anonymousContext(request);
    const { token } = await body(request, verifyEmailSchema);
    return emailVerification.verifyEmail(service, token);
  });
