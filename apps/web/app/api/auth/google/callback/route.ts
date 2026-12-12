import { auth } from '@carebridge/app';
import { NextResponse } from 'next/server';
import { authLimits, PENDING_MAX_AGE } from '@/server/auth-routes';
import {
  exchangeGoogleCode,
  flowSchema,
  GOOGLE_AGE,
  GOOGLE_FLOW,
  GOOGLE_SIGNUP,
  googleConfig,
  googlePortals,
  readGoogleCookie,
  sealGoogleCookie,
} from '@/server/google-auth';
import { json } from '@/server/http';
import {
  anonymousContext,
  clearCookie,
  PENDING_COOKIE,
  readCookie,
  setCookie,
} from '@/server/principal';

export async function GET(request: Request) {
  const config = googleConfig();
  if (!config) return json({ error: { message: 'Google sign-in is unavailable.' } }, 404);
  const flow = readGoogleCookie(
    config.clientSecret,
    GOOGLE_FLOW,
    readCookie(request, GOOGLE_FLOW),
    flowSchema,
  );
  const params = new URL(request.url).searchParams;
  const code = params.get('code');
  function redirect(path: string) {
    const response = NextResponse.redirect(new URL(path, config!.redirectUri), 303);
    response.headers.set('cache-control', 'no-store');
    response.headers.set('referrer-policy', 'no-referrer');
    response.headers.append('set-cookie', clearCookie(request, GOOGLE_FLOW));
    return response;
  }
  const retry = '/auth/google?portal=' + (flow?.portal ?? 'nurse') + '&step=failed';
  if (!flow || !code || params.get('state') !== flow.state || params.has('error'))
    return redirect(retry);
  try {
    const identity = await exchangeGoogleCode(config, code, flow.verifier);
    if (flow.signup) {
      const response = redirect('/nurse/sign-up');
      response.headers.append(
        'set-cookie',
        setCookie(
          request,
          GOOGLE_SIGNUP,
          sealGoogleCookie(config.clientSecret, GOOGLE_SIGNUP, identity),
          GOOGLE_AGE,
        ),
      );
      return response;
    }
    const kind = googlePortals[flow.portal];
    const pending = await auth.googleSignIn(
      await anonymousContext(request),
      kind,
      identity,
      authLimits(),
    );
    const response = redirect('/auth/google?portal=' + flow.portal + '&step=' + pending.next);
    response.headers.append(
      'set-cookie',
      setCookie(request, PENDING_COOKIE[kind], pending.token, PENDING_MAX_AGE),
    );
    return response;
  } catch {
    return redirect(retry);
  }
}
