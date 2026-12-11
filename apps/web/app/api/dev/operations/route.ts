import { NotFoundError, operations } from '@carebridge/app';
import { operationsFakeCommand } from '@carebridge/domain';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';
import { isProduction } from '@/server/runtime';

export const POST = (request: Request) =>
  handle(async () => {
    if (isProduction) throw new NotFoundError();
    return operations.simulateVendor(
      await staffContext(request),
      await body(request, operationsFakeCommand),
    );
  });
