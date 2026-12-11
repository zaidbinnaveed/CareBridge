import { onboarding, operations, systemPrincipal } from '@carebridge/app';
import { NotFoundError } from '@carebridge/app';
import { handle } from '@/server/http';
import { context } from '@/server/principal';
import { appBaseUrl } from '@/server/runtime';
import { commercialSigningPath, fakeSigner } from '@/server/fake-signing';

/**
 * Local fake e-signature vendor's "sign" button. Marks the
 * envelope signed in the fake, then runs the same sync a real vendor
 * callback would, and sends the signer back to the onboarding page.
 */
export const POST = (request: Request, ctx: RouteContext<'/api/dev/fake-esign/[envelopeId]'>) =>
  handle(async () => {
    const { envelopeId } = await ctx.params;
    const vendor = await context(request, systemPrincipal('fake-esign-callback'));
    const returnPath = envelopeId.startsWith('fake-commercial-')
      ? await commercialSigningPath(envelopeId, request)
      : '/nurse/onboarding';
    const signer = await fakeSigner(envelopeId);
    const current = signer.describe(envelopeId);
    const commercial = current.kind === 'FAMILY_AGREEMENT' || current.kind === 'CHANGE_ORDER';
    const form = await request.formData();
    if (current.status === 'SENT' || current.status === 'VIEWED') {
      if (form.get('decision') === 'decline') signer.simulateDeclined(envelopeId);
      else signer.simulateSigned(envelopeId);
    }
    if (commercial) {
      const episodeId = await operations.syncCommercialEnvelope(vendor, envelopeId);
      if (!episodeId) throw new NotFoundError();
      return Response.redirect(appBaseUrl() + returnPath, 303);
    }
    await onboarding.syncEnvelope(vendor, envelopeId);
    return Response.redirect(`${appBaseUrl()}/nurse/onboarding`, 303);
  });
