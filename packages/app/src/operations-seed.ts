import { audit } from './audit.ts';
import { loadSettings, systemPrincipal, type AppDeps } from './context.ts';
import {
  operationsBandsSeed,
  operationsCalendarSeed,
  operationsSeedRates,
} from './operations-data.ts';

/** Fictional rates and coverage for the local demo. Preserve existing configuration. */
export async function seedOperations(deps: AppDeps) {
  const data = deps.repos.operations;
  await deps.repos.transaction(async () => {
    const { businessTimeZone, currency } = await loadSettings(deps.repos);
    const [hours, bands, coverage, rateTables] = await Promise.all([
      data.hours.find({}),
      data.bands.find({}),
      data.postalCodes.find({}),
      data.rateTables.find({}),
    ]);
    if (hours.length === 0) {
      for (const row of operationsCalendarSeed(businessTimeZone)) await data.hours.insert(row);
    }
    if (bands.length === 0) {
      for (const row of operationsBandsSeed) await data.bands.insert(row);
    }
    if (coverage.length === 0) {
      for (const postalCode of ['10001', '10002', '10003', '10004', '75500']) {
        await data.postalCodes.insert({ postalCode, zoneId: null, active: true });
      }
    }
    if (rateTables.length > 0 || !currency) return;
    const table = await data.rateTables.insert({
      name: 'Illustrative home nursing rates',
      status: 'ACTIVE',
    });
    const version = await data.rateVersions.insert({
      rateTableId: table.id,
      version: 1,
      effectiveFrom: new Date('2000-01-01T00:00:00Z'),
      lockedAt: deps.now(),
      lines: { currency, ...operationsSeedRates },
    });
    await audit(
      {
        ...deps,
        principal: systemPrincipal('demo-operations-seed'),
        request: { ipAddress: null, requestId: null, userAgent: null },
      },
      {
        action: 'rate_version.seeded',
        entityType: 'RateVersion',
        entityId: version.id,
        after: { rateTableId: table.id, currency, illustrative: true },
      },
    );
  });
}
