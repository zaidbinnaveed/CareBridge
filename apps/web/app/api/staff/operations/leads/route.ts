import { operations } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

export const GET = (request: Request) =>
  handle(async () => operations.listLeads(await staffContext(request)));
