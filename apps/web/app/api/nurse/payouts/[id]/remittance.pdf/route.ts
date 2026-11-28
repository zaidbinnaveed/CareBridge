import { payouts } from '@carebridge/app';
import { handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-6.3: remittance summary PDF for one pay period (own payouts only; downloads are audited). */
export const GET = (
  request: Request,
  ctx: RouteContext<'/api/nurse/payouts/[id]/remittance.pdf'>,
) =>
  handle(async () => {
    const pdf = await payouts.getMyRemittancePdf(
      await nurseContext(request),
      (await ctx.params).id,
    );
    return new Response(new Blob([pdf.body as BlobPart], { type: 'application/pdf' }), {
      headers: {
        'content-disposition': `attachment; filename="${pdf.filename}"`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  });
