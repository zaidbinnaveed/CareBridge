import { partners } from '@carebridge/app';
import { partnerReferralInput } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { partnerContext } from '@/server/principal';

export const GET = (request: Request) =>
  handle(async () => partners.dashboard(await partnerContext(request)));

export const POST = (request: Request) =>
  handle(async () =>
    partners.submit(await partnerContext(request), await body(request, partnerReferralInput)),
  );
