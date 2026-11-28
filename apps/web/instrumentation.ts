/**
 * Runs once when the Next server starts (before it handles requests): starts
 * the background job timers. Test mode never starts them; the e2e suite
 * triggers jobs itself, time-travelled, so runs are deterministic.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.CAREBRIDGE_TEST_MODE === '1') return;
  const { getScheduler } = await import('./server/runtime');
  await getScheduler().start();
}
