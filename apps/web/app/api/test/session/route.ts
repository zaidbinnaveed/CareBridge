import { NotFoundError, auth } from '@carebridge/app';
import { z } from 'zod';
import { TEST_SESSION_MAX_AGE } from '@/server/auth-routes';
import { body, handle, json } from '@/server/http';
import { SESSION_COOKIE, anonymousContext, setCookie } from '@/server/principal';
import { requireTestMode } from '@/server/test-hooks';

const schema = z.strictObject({ kind: z.enum(['nurse', 'staff']), email: z.string() });

/** AUTOMATED TESTS ONLY: a session cookie without the sign-in steps. */
export const POST = (request: Request) =>
  handle(async () => {
    requireTestMode();
    const input = await body(request, schema);
    const kind = input.kind === 'nurse' ? 'portal' : 'staff';
    const token = await auth.issueTestSession(await anonymousContext(request), kind, input.email);
    if (!token) throw new NotFoundError('no such account');
    return json({ ok: true }, 200, {
      'set-cookie': setCookie(request, SESSION_COOKIE[kind], token, TEST_SESSION_MAX_AGE),
    });
  });
