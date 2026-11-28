import { onboarding } from '@carebridge/app';
import { verifyTaxFormsSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** N-2.5: staff check of the tax-form package. */
export const POST = (
  request: Request,
  ctx: RouteContext<'/api/staff/nurses/[id]/tax-forms/review'>,
) =>
  handle(async () => {
    const service = await staffContext(request);
    const input = await body(request, verifyTaxFormsSchema);
    return onboarding.reviewTaxForms(service, (await ctx.params).id, input);
  });
