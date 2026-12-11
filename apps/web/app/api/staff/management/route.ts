import { management } from '@carebridge/app';
import { managementCommand } from '@carebridge/domain';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

export const POST = (request: Request) =>
  handle(async () =>
    management.execute(await staffContext(request), await body(request, managementCommand)),
  );
