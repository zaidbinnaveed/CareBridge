/**
 * Launcher for `next dev` / `next start` / `next build` that enforces the
 * Go-Live Gate BEFORE Next starts, so with ALLOW_REAL_PHI=true (and the gate
 * not satisfied) no server ever listens and no request is ever served
 * (privacy boundary #8; fixes the M0 must-fix where Next printed "Ready" and
 * served for ~300 ms before next.config.ts exited).
 *
 * It reads the same .env files Next would (apps/web/.env.local, .env.<mode>,
 * .env; real environment variables win), then evaluates the gate, then
 * replaces itself with Next. next.config.ts keeps its own check as a second
 * line of defence.
 *
 * Usage: node scripts/serve.ts <dev|start|build> [next args...]
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { evaluatePhiStartupGate, stubGoLiveGateStatus } from '@carebridge/domain';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const [command = 'dev', ...rest] = process.argv.slice(2);
const mode = command === 'dev' ? 'development' : 'production';

for (const file of ['.env.local', `.env.${mode}`, '.env', '../../.env']) {
  const path = join(appDir, file);
  if (!existsSync(path)) continue;
  for (const [key, value] of Object.entries(parseEnv(readFileSync(path, 'utf8')))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

const decision = evaluatePhiStartupGate(process.env.ALLOW_REAL_PHI, stubGoLiveGateStatus());
if (!decision.allowStart) {
  console.error(`[carebridge] ${decision.reason}`);
  process.exit(1);
}
// `next start` may run test hooks only for the e2e build, started as a test process.
const e2eBuild = process.env.CAREBRIDGE_E2E_BUILD === '1';
if (e2eBuild && process.env.NODE_ENV !== 'test') {
  console.error('[carebridge] CAREBRIDGE_E2E_BUILD needs NODE_ENV=test (build and start).');
  process.exit(1);
}
if (
  process.env.CAREBRIDGE_TEST_MODE === '1' &&
  mode === 'production' &&
  command !== 'build' &&
  !e2eBuild
) {
  console.error('[carebridge] CAREBRIDGE_TEST_MODE is refused for `next start`.');
  process.exit(1);
}

const nextBin = createRequire(join(appDir, 'package.json')).resolve('next/dist/bin/next');
const child = spawn(process.execPath, [nextBin, command, ...rest], {
  cwd: appDir,
  stdio: 'inherit',
  env: { ...process.env, CAREBRIDGE_BUILDING: command === 'build' ? '1' : '' },
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => child.kill(signal));
}
child.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
