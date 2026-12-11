import { operations, contextFor, systemPrincipal, NotFoundError } from '@carebridge/app';
import { getApp, isProduction } from './runtime';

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
