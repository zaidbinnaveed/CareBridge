import { family } from '@carebridge/app';
import { handle } from '@/server/http';
import { familyContext } from '@/server/principal';

export const GET = (request: Request) =>
  handle(async () => family.listEngagements(await familyContext(request)));
