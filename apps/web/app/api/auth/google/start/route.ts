import { NextResponse } from 'next/server';
import {
  GOOGLE_AGE,
  GOOGLE_FLOW,
  googleAuthorization,
  googleConfig,
  newGoogleFlow,
  portalSchema,
  sealGoogleCookie,
} from '@/server/google-auth';
import { json } from '@/server/http';
import { setCookie } from '@/server/principal';

export function GET(request: Request) {
  const config = googleConfig();
  const params = new URL(request.url).searchParams;
  const portal = portalSchema.safeParse(params.get('portal'));
  const signup = params.get('mode') === 'signup';
  if (!config || !portal.success || (signup && portal.data !== 'nurse'))
    return json({ error: { message: 'Google sign-in is unavailable.' } }, 404);
  const flow = newGoogleFlow(portal.data, signup);
  const response = NextResponse.redirect(googleAuthorization(config, flow));
  response.headers.set('cache-control', 'no-store');
  response.headers.append(
    'set-cookie',
    setCookie(
      request,
      GOOGLE_FLOW,
      sealGoogleCookie(config.clientSecret, GOOGLE_FLOW, flow),
      GOOGLE_AGE,
    ),
  );
  return response;
}
