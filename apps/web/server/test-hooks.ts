/**
 * Test-mode guard for /api/test/*: these routes answer 404 unless
 * CAREBRIDGE_TEST_MODE=1, outside production, without real PHI.
 */
import { NotFoundError } from '@carebridge/app';
import { testMode } from './runtime';

export function requireTestMode(): void {
  if (!testMode()) throw new NotFoundError();
}
