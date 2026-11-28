import type { NextConfig } from 'next';
import { assertPhiStartupGate } from '@carebridge/domain';

// Go-Live Gate: refuse to start (dev, build or start) when ALLOW_REAL_PHI=true
// and the gate is not satisfied. In M0 the gate board is a stub with nothing
// green, so ALLOW_REAL_PHI=true always refuses. Next loads .env files before
// evaluating this config, so values from apps/web/.env are honoured.
assertPhiStartupGate(process.env.ALLOW_REAL_PHI);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Don't let `next dev` write apps/web/AGENTS.md; agent guidance lives in the root CLAUDE.md.
  agentRules: false,
  transpilePackages: [
    '@carebridge/app',
    '@carebridge/domain',
    '@carebridge/integrations',
    '@carebridge/ui',
  ],
};

export default nextConfig;
