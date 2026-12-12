import { partners } from '@carebridge/app';
import { handle } from '@/server/http';
import { partnerContext } from '@/server/principal';

export const GET = (request: Request, route: { params: Promise<{ code: string }> }) =>
  handle(async () =>
    partners.referralDetail(await partnerContext(request), (await route.params).code),
  );
