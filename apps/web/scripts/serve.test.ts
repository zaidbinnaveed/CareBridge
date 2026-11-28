import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Privacy boundary #8 / M0 must-fix: with ALLOW_REAL_PHI=true the gate refuses
// BEFORE Next starts, so no port is ever opened and no request is served.

const script = join(import.meta.dirname, 'serve.ts');
const PORT = 3197;

function portOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

function launch(env: Record<string, string>, command = 'start') {
  const child = spawn(process.execPath, [script, command, '--port', String(PORT)], {
    env: { ...process.env, ...env },
  });
  let output = '';
  child.stdout.on('data', (d) => (output += String(d)));
  child.stderr.on('data', (d) => (output += String(d)));
  return {
    child,
    done: new Promise<{ code: number | null; output: string }>((resolve) =>
      child.on('exit', (code) => resolve({ code, output })),
    ),
  };
}

describe('Go-Live Gate runs before the server listens', () => {
  it.each(['true', 'yes'])(
    'ALLOW_REAL_PHI=%s: exits 1, never listens',
    async (flag) => {
      const { done } = launch({ ALLOW_REAL_PHI: flag });
      const probes: boolean[] = [];
      const poll = setInterval(() => void portOpen(PORT).then((open) => probes.push(open)), 20);
      const { code, output } = await done;
      clearInterval(poll);
      probes.push(await portOpen(PORT));
      expect(code).toBe(1);
      expect(output).toMatch(/Refusing to start/);
      expect(output).not.toMatch(/Ready|Local:/);
      expect(probes.every((open) => !open)).toBe(true);
    },
    30_000,
  );

  it('refuses test mode for next start', async () => {
    const { done } = launch({
      ALLOW_REAL_PHI: 'false',
      CAREBRIDGE_TEST_MODE: '1',
      CAREBRIDGE_E2E_BUILD: '',
    });
    const { code, output } = await done;
    expect(code).toBe(1);
    expect(output).toMatch(/CAREBRIDGE_TEST_MODE is refused/);
  }, 30_000);

  // Owner decision 2026-11-28: e2e runs on a production-optimised build, which
  // may carry test hooks only as a NODE_ENV=test process.
  it.each(['build', 'start'])(
    'refuses the e2e build flag outside NODE_ENV=test (%s)',
    async (command) => {
      const { done } = launch(
        { ALLOW_REAL_PHI: 'false', CAREBRIDGE_E2E_BUILD: '1', NODE_ENV: 'production' },
        command,
      );
      const { code, output } = await done;
      expect(code).toBe(1);
      expect(output).toMatch(/CAREBRIDGE_E2E_BUILD needs NODE_ENV=test/);
    },
    30_000,
  );
});
