import { onboarding, systemPrincipal } from '@carebridge/app';
import { NotFoundError } from '@carebridge/app';
import { handle } from '@/server/http';
import { context } from '@/server/principal';
import { appBaseUrl, getApp } from '@/server/runtime';

/**
 * Phase 1 only: the FAKE e-signature vendor's "sign" button. Marks the
 * envelope signed in the fake, then runs the same sync a real vendor
 * callback would, and sends the signer back to the onboarding page.
 */
export const POST = (request: Request, ctx: RouteContext<'/api/dev/fake-esign/[envelopeId]'>) =>
  handle(async () => {
    const fakes = (await getApp()).deps.fakes;
    if (!fakes) throw new NotFoundError();
    const { envelopeId } = await ctx.params;
    const form = await request.formData();
    if (form.get('decision') === 'decline') fakes.eSignature.simulateDeclined(envelopeId);
    else fakes.eSignature.simulateSigned(envelopeId);
    await onboarding.syncEnvelope(
      await context(request, systemPrincipal('fake-esign-callback')),
      envelopeId,
    );
    return Response.redirect(`${appBaseUrl()}/nurse/onboarding`, 303);
  });
