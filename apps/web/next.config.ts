import type { NextConfig } from 'next';
import { assertPhiStartupGate } from '@carebridge/domain';

// Go-Live Gate: refuse to start (dev, build or start) when ALLOW_REAL_PHI=true
// and the gate is not satisfied. In M0 the gate board is a stub with nothing
// green, so ALLOW_REAL_PHI=true always refuses. Next loads .env files before
// evaluating this config, so values from apps/web/.env are honoured.
assertPhiStartupGate(process.env.ALLOW_REAL_PHI);

const E2E_BUILD = process.env.CAREBRIDGE_E2E_BUILD === '1';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  // Owner decision 2026-11-28: the e2e suite runs on a production-optimised
  // build, not the dev server. That build (CAREBRIDGE_E2E_BUILD=1, NODE_ENV=test)
  // goes to its own folder and is the only one compiled with the test hooks
  // and the development seed. The flag is inlined at build time, so in every
  // other build it is '' and that code is removed from the bundle.
  ...(E2E_BUILD ? { distDir: '.next-e2e' } : {}),
  env: { CAREBRIDGE_E2E_BUILD: E2E_BUILD ? '1' : '' },
  // Don't let `next dev` write apps/web/AGENTS.md; agent guidance lives in the root CLAUDE.md.
  agentRules: false,
  serverExternalPackages: ['pg-boss'],
  transpilePackages: [
    '@carebridge/app',
    '@carebridge/db',
    '@carebridge/domain',
    '@carebridge/integrations',
    '@carebridge/ui',
  ],
};

export default nextConfig;
