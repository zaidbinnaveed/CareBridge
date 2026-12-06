/** Initialise storage before requests and start background jobs outside tests. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.CAREBRIDGE_BUILDING === '1') return;
  const { getApp, getScheduler, testMode } = await import('./server/runtime');
  await getApp();
  if (!testMode()) await (await getScheduler()).start();
}
