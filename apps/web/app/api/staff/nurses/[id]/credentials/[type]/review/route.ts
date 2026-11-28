import { onboarding } from '@carebridge/app';
import { credentialType, verifyCredentialSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** Verify or reject a credential document (executives). */
export const POST = (
  request: Request,
  ctx: RouteContext<'/api/staff/nurses/[id]/credentials/[type]/review'>,
) =>
  handle(async () => {
    const service = await staffContext(request);
    const { id, type } = await ctx.params;
    const input = await body(request, verifyCredentialSchema);
    return onboarding.reviewCredential(
      service,
      id,
      credentialType.parse(type.toUpperCase()),
      input,
    );
  });
