import { operations } from '@carebridge/app';
import { operationsCommand } from '@carebridge/domain';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

export const POST = (request: Request) =>
  handle(async () =>
    operations.execute(await staffContext(request), await body(request, operationsCommand)),
  );
