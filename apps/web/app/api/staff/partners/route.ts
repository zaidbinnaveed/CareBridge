import { partners } from '@carebridge/app';
import { partnerManagementInput } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

export const GET = (request: Request) =>
  handle(async () => partners.listOrganizations(await staffContext(request)));

export const POST = (request: Request) =>
  handle(async () =>
    partners.manage(await staffContext(request), await body(request, partnerManagementInput)),
  );
