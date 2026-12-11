import {
  AppError,
  family,
  operations,
  contextFor,
  systemPrincipal,
  NotFoundError,
} from '@carebridge/app';
import { cookies } from 'next/headers';
import { principalFor, SESSION_COOKIE, sessionFromCookies } from './principal';
import { getApp, isProduction } from './runtime';

export async function commercialSigningPath(envelopeId: string, request?: Request) {
  if (isProduction) throw new NotFoundError();
  const { deps } = await getApp();
  for (const kind of ['family', 'staff'] as const) {
    const principal = request
      ? await principalFor(request, kind)
      : await sessionFromCookies((await cookies()).get(SESSION_COOKIE[kind])?.value, kind);
    if (!principal) continue;
    try {
      return await family.commercialSigningAccess(contextFor(deps, principal), envelopeId);
    } catch (error) {
      if (!(error instanceof AppError) || ![403, 404].includes(error.status)) throw error;
    }
  }
  throw new NotFoundError();
}

/** Rehydrate a pending fictional family envelope after an app restart. */
export async function fakeSigner(envelopeId: string) {
  const { deps } = await getApp();
  const signer = deps.fakes?.eSignature;
  if (!signer) throw new NotFoundError();
  if (envelopeId.startsWith('fake-commercial-')) {
    if (isProduction) throw new NotFoundError();
    const envelope = await operations.commercialFixture(
      contextFor(deps, systemPrincipal('fake-esign')),
      envelopeId,
    );
    if (!envelope) throw new NotFoundError();
    signer.restoreCommercialEnvelope(envelope);
  }
  return signer;
}
