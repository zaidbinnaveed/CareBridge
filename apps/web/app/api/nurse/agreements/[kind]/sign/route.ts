import { NotFoundError, onboarding } from '@carebridge/app';
import { handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

const KINDS = { contractor: 'CONTRACTOR', privacy: 'PRIVACY' } as const;

/** N-1.5, N-1.6: start an e-signature envelope; returns the signing URL. */
export const POST = (request: Request, ctx: RouteContext<'/api/nurse/agreements/[kind]/sign'>) =>
  handle(async () => {
    const { kind } = await ctx.params;
    const k = KINDS[kind as keyof typeof KINDS];
    if (!k) throw new NotFoundError('unknown agreement');
    return onboarding.startSigning(await nurseContext(request), k);
  });
