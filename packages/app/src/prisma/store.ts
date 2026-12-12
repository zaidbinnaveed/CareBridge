/**
 * Postgres (Prisma) implementation of every repository (Stage 6). It mirrors
 * src/memory/store.ts method for method, so the same service tests pass on
 * both (the suite runs on each: CAREBRIDGE_TEST_DB=postgres):
 *
 *   - Rows are mapped to the record types field for field (records.ts);
 *     Decimal columns become numbers, extra columns are left out.
 *   - Lists the memory store returns in insertion order are ordered by id:
 *     ids are monotonic UUIDv7 (./ids.ts), so id order is insertion order.
 *   - Timestamps come from the application clock, as in memory, so tests can
 *     time-travel; the database defaults apply only to rows written elsewhere.
 *   - Unique-key and CHECK violations raise ConflictError, a missing row on
 *     update raises NotFoundError (same as memory).
 *   - Transactions are serialized, as in memory: a process-local queue keeps
 *     the connection pool free, and a transaction-scoped advisory lock covers
 *     other processes (a second web server, a job worker). Nested calls join
 *     the outer transaction. Phase 1 volumes make this a safe default; it can
 *     be narrowed per aggregate later.
 *   - The database itself enforces the integrity guards (append-only audit
 *     log, one current assignment per shift, 8-16 h shifts ...).
 */
import {
  allocateRecordId,
  type Agreement,
  type BusinessHoursCalendar,
  type ChangeOrder,
  type ComplexityBandConfig,
  type FamilyPayerContact,
  type HolidayCalendar,
  type Lead,
  type LedgerEntry,
  type NteCap,
  type NteIncreaseRequest,
  type Payment,
  type Quote,
  type QuoteVersion,
  type RateSheet,
  type RateTable,
  type RateVersion,
  type Referral,
  type ReferralPartner,
  type PartnerContact,
  type PointsLedger,
  type RetainerWallet,
  type ZipAllowlist,
} from '@carebridge/db';
import type { ConfigChangeRequest, Invoice, ReconciliationDraft } from '@carebridge/db';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, createPrismaClient, type Db } from '@carebridge/db';
import { ConflictError, NotFoundError } from '../errors.ts';
import type {
  AuditLogRow,
  ChannelMessageRow,
  ChecklistCompletionRow,
  ChecklistTemplateRow,
  ClockEventRow,
  CredentialAlertRow,
  CredentialDocumentRow,
  CredentialRow,
  EmailVerificationRow,
  EpisodeChannelRow,
  EpisodeRow,
  GeoExceptionRow,
  GoLiveGateRow,
  HouseholdRow,
  MemberRow,
  NurseAgreementRow,
  NurseProfileRow,
  PayoutItemRow,
  PayoutRow,
  PortalAccountRow,
  RemittanceRow,
  SessionRow,
  ShiftAssignmentRow,
  ShiftRow,
  StaffUserRow,
  SystemSettingRow,
  TaskRow,
  TaxFormDocumentRow,
  TimesheetApprovalRow,
  TimesheetRow,
  TrustedDeviceRow,
  ZoneRow,
} from '../records.ts';
import type { NewRow, Patch, Repositories } from '../repositories.ts';
import type { DataTable, DataTables } from '../tables.ts';
import { uuidv7 } from './ids.ts';

type Client = Db | Prisma.TransactionClient;
type Obj = Record<string, unknown>;

/** The structural slice of a Prisma model delegate these repositories use. */
interface Delegate {
  findMany(args?: object): Promise<Obj[]>;
  findFirst(args: object): Promise<Obj | null>;
  findUnique(args: object): Promise<Obj | null>;
  create(args: object): Promise<Obj>;
  update(args: object): Promise<Obj>;
  upsert(args: object): Promise<Obj>;
  deleteMany(args: object): Promise<{ count: number }>;
}

/** Arbitrary key for pg_advisory_xact_lock: "CareBridge write lock". */
const WRITE_LOCK_KEY = 7_221_906_001;

// ---------------------------------------------------------------------------
// Row mapping
// ---------------------------------------------------------------------------

const decimal = (v: unknown): number => (v === null || v === undefined ? NaN : Number(v));

/** Copies exactly `keys` from a database row (whitelist, as the serializers do). */
function pick<T>(row: Obj, keys: readonly (keyof T & string)[]): T {
  const out: Obj = {};
  for (const k of keys) out[k] = row[k] ?? null;
  return out as T;
}

const TIMESTAMPS = ['createdAt', 'updatedAt'] as const;

const K = {
  staffUser: [
    'reconciliationDelegatedUntil',
    'id',
    'email',
    'firstName',
    'lastName',
    'status',
    'passwordHash',
    'mfaSecretEnc',
    'mfaEnabledAt',
    'mfaLastStep',
    'failedLoginCount',
    'lockedUntil',
    'lastLoginAt',
    'deletedAt',
    ...TIMESTAMPS,
  ],
  portalAccount: [
    'googleSubject',
    'id',
    'type',
    'email',
    'emailVerifiedAt',
    'pendingEmail',
    'phone',
    'status',
    'passwordHash',
    'mfaSecretEnc',
    'mfaEnabledAt',
    'mfaLastStep',
    'failedLoginCount',
    'lockedUntil',
    'lastLoginAt',
    'emailConsent',
    'emailConsentAt',
    'smsConsent',
    'smsConsentAt',
    'deletedAt',
    ...TIMESTAMPS,
  ],
  session: [
    'id',
    'tokenHash',
    'accountId',
    'mfaVerifiedAt',
    'createdAt',
    'lastSeenAt',
    'expiresAt',
    'revokedAt',
    'ipAddress',
    'userAgent',
  ],
  trustedDevice: [
    'id',
    'accountId',
    'tokenHash',
    'label',
    'createdAt',
    'lastUsedAt',
    'expiresAt',
    'revokedAt',
  ],
  emailVerification: [
    'id',
    'portalAccountId',
    'email',
    'tokenHash',
    'expiresAt',
    'usedAt',
    'createdAt',
  ],
  household: [
    'deletedAt',
    'id',
    'name',
    'addressLine1',
    'addressLine2',
    'city',
    'region',
    'postalCode',
    'latitude',
    'longitude',
    'timeZone',
    ...TIMESTAMPS,
  ],
  member: [
    'deletedAt',
    'id',
    'householdId',
    'firstName',
    'lastName',
    'displayName',
    'maskedName',
    'workingId',
    ...TIMESTAMPS,
  ],
  episode: [
    'deletedAt',
    'id',
    'episodeCode',
    'householdId',
    'memberId',
    'stage',
    'coordinatorId',
    'timeZone',
    'operationalInstructions',
    'stageChangedAt',
    'complexityBand',
    'questionnaireCompleted',
    'questionnaireCompletedAt',
    'carePlanCreated',
    'carePlanCreatedAt',
    'legalHold',
    ...TIMESTAMPS,
  ],
  channel: ['id', 'episodeId', 'createdAt'],
  message: [
    'id',
    'channelId',
    'authorStaffId',
    'authorPortalAccountId',
    'body',
    'audience',
    'clinicalWarning',
    'clinicalWarningTerms',
    'createdAt',
  ],
  zone: ['id', 'name'],
  nurse: [
    'id',
    'portalAccountId',
    'legalName',
    'displayName',
    'roleTier',
    'stage',
    'stageChangedAt',
    'zoneId',
    'languages',
    'specialties',
    'availability',
    'hourlyRateCents',
    'taxFormsComplete',
    'taxFormsCompletedAt',
    'benchHoldReason',
    'benchHoldSource',
    'benchHoldStartedAt',
    'benchHoldLiftReason',
    'benchHoldLiftRequires',
    'reactivatedAt',
    'deletedAt',
    ...TIMESTAMPS,
  ],
  credential: [
    'id',
    'nurseId',
    'type',
    'status',
    'issuedOn',
    'expiresOn',
    'verifiedById',
    'verifiedAt',
    'rejectionReason',
    ...TIMESTAMPS,
  ],
  credentialDocument: [
    'id',
    'credentialId',
    'storageKey',
    'originalFilename',
    'mimeType',
    'sizeBytes',
    'issuedOn',
    'expiresOn',
    'uploadedAt',
    'reviewedAt',
  ],
  credentialAlert: ['id', 'credentialId', 'threshold', 'expiresOn', 'sentAt'],
  taxForm: [
    'id',
    'nurseId',
    'storageKey',
    'originalFilename',
    'mimeType',
    'sizeBytes',
    'uploadedAt',
    'verifiedById',
    'verifiedAt',
    'rejectionReason',
  ],
  agreement: [
    'id',
    'nurseId',
    'envelopeId',
    'status',
    'documentVersion',
    'sentAt',
    'signedAt',
    ...TIMESTAMPS,
  ],
  checklistTemplate: ['id', 'name', 'version', 'items'],
  shift: [
    'id',
    'episodeId',
    'roleTier',
    'startsAt',
    'endsAt',
    'checklistTemplateId',
    'replacementRequired',
    'status',
    'documentationComplete',
    'documentationCompleteAt',
    'deletedAt',
    ...TIMESTAMPS,
  ],
  assignment: [
    'id',
    'shiftId',
    'nurseId',
    'assignedById',
    'status',
    'assignedAt',
    'releasedAt',
    'releaseReason',
    'tierOverrideReason',
    ...TIMESTAMPS,
  ],
  clockEvent: [
    'id',
    'shiftId',
    'nurseId',
    'kind',
    'at',
    'lat',
    'lng',
    'accuracyM',
    'distanceM',
    'accepted',
    'geoExceptionId',
    'createdAt',
  ],
  geoException: [
    'id',
    'shiftId',
    'nurseId',
    'kind',
    'clockEventDraft',
    'reason',
    'status',
    'reviewedById',
    'reviewedAt',
    ...TIMESTAMPS,
  ],
  completion: ['id', 'shiftId', 'itemKey', 'completedByNurseId', 'completedAt'],
  timesheet: [
    'id',
    'shiftId',
    'nurseId',
    'clinicalMinutes',
    'nonClinicalMinutes',
    'surchargeTags',
    'status',
    'exceptionReason',
    'varianceMinutes',
    'submittedAt',
    'lockedAt',
    ...TIMESTAMPS,
  ],
  approval: ['id', 'timesheetId', 'step', 'decision', 'byId', 'at', 'note', 'clearedAt'],
  payout: [
    'id',
    'nurseId',
    'periodStart',
    'periodEnd',
    'status',
    'holdReasons',
    'totalCents',
    'railReference',
    'paidAt',
    ...TIMESTAMPS,
  ],
  payoutItem: ['id', 'payoutId', 'timesheetId', 'amountCents', 'createdAt'],
  remittance: ['id', 'payoutId', 'storageKey', 'generatedAt'],
  task: [
    'id',
    'type',
    'status',
    'title',
    'description',
    'ownerId',
    'createdById',
    'dueAt',
    'completedAt',
    'episodeId',
    'nurseId',
    'shiftId',
    'timesheetId',
    'geoExceptionId',
    ...TIMESTAMPS,
  ],
  audit: [
    'id',
    'occurredAt',
    'actorType',
    'actorStaffId',
    'actorPortalAccountId',
    'action',
    'entityType',
    'entityId',
    'before',
    'after',
    'ipAddress',
    'userAgent',
    'requestId',
  ],
} as const;

const toHousehold = (r: Obj): HouseholdRow => ({
  ...pick<HouseholdRow>(r, K.household),
  latitude: decimal(r.latitude),
  longitude: decimal(r.longitude),
});
const toClockEvent = (r: Obj): ClockEventRow => ({
  ...pick<ClockEventRow>(r, K.clockEvent),
  lat: decimal(r.lat),
  lng: decimal(r.lng),
});
const toStaffUser = (r: Obj): StaffUserRow => ({
  ...pick<StaffUserRow>(r, K.staffUser),
  roles: ((r.roles as { role: { key: string } }[] | undefined) ?? [])
    .map((x) => x.role.key)
    .sort() as unknown as StaffUserRow['roles'],
});
const STAFF_INCLUDE = { roles: { include: { role: true } } } as const;

/** JSON columns: SQL NULL for nullable ones, JSON null for required ones. */
const nullableJson = (v: unknown) => (v === null || v === undefined ? Prisma.DbNull : v);
const requiredJson = (v: unknown) => (v === null ? Prisma.JsonNull : v);

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** Postgres SQLSTATE of a driver-adapter error, when there is one. */
function sqlState(e: unknown): string | undefined {
  const err = e as { code?: unknown; meta?: { driverAdapterError?: { cause?: Obj } } };
  const cause = err.meta?.driverAdapterError?.cause;
  const original = cause?.originalCode ?? cause?.code;
  return typeof original === 'string' ? original : undefined;
}

function translate(e: unknown, table: string, id?: string): never {
  const code = (e as { code?: unknown }).code;
  const state = sqlState(e);
  if (code === 'P2025') throw new NotFoundError(`${table} ${id ?? ''} not found`.trim());
  if (code === 'P2002' || state === '23505') {
    throw new ConflictError(`${table}: duplicate key`);
  }
  if (code === 'P2004' || state === '23514') {
    throw new ConflictError(`${table}: check constraint violated`);
  }
  throw e;
}

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

export interface PrismaStoreOptions {
  readonly databaseUrl?: string;
  readonly client?: Db;
  /** The application clock (timestamps written by the repositories). */
  readonly now?: () => Date;
}

export class PrismaStore {
  readonly client: Db;
  readonly now: () => Date;
  readonly #als = new AsyncLocalStorage<Prisma.TransactionClient>();
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: PrismaStoreOptions = {}) {
    this.client = options.client ?? createPrismaClient(options.databaseUrl);
    this.now = options.now ?? (() => new Date());
  }

  /** The transaction client inside a transaction, the pool outside. */
  db(): Client {
    return this.#als.getStore() ?? this.client;
  }

  delegate(model: string): Delegate {
    return (this.db() as unknown as Record<string, Delegate>)[model] as Delegate;
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    if (this.#als.getStore()) return fn();
    const run = () =>
      this.client.$transaction(
        async (tx) => {
          // (The lock function returns void, which Prisma cannot decode; select a constant.)
          await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(${WRITE_LOCK_KEY}::bigint)`;
          return this.#als.run(tx, fn);
        },
        // Password hashing (scrypt) can run inside a sign-in transaction.
        { maxWait: 60_000, timeout: 60_000 },
      );
    const result = this.#queue.then(run, run);
    this.#queue = result.catch(() => undefined);
    return result;
  }

  async disconnect(): Promise<void> {
    await this.client.$disconnect();
  }

  /** A generic table: insert/update with the app clock, mapped rows, translated errors. */
  table<T extends { readonly id: string }>(
    model: string,
    map: (row: Obj) => T,
    options: {
      readonly stamps?: 'both' | 'created' | 'none';
      /** Turns a record (or patch) into Prisma data; `mode` tells create from update. */
      readonly write?: (data: Obj, mode: 'create' | 'update') => Obj;
      readonly include?: object;
    } = {},
  ): DataTable<T> & {
    find(where: object, orderBy?: object | object[]): Promise<T[]>;
    first(where: object, orderBy?: object | object[]): Promise<T | null>;
  } {
    const stamps = options.stamps ?? 'none';
    const write = options.write ?? ((d: Obj) => d);
    const include = options.include ? { include: options.include } : {};
    const d = () => this.delegate(model);
    return {
      all: async () => (await d().findMany({ orderBy: { id: 'asc' }, ...include })).map(map),
      get: async (id) => {
        const r = await d().findUnique({ where: { id }, ...include });
        return r ? map(r) : null;
      },
      find: async (where, orderBy = { id: 'asc' }) =>
        (await d().findMany({ where, orderBy, ...include })).map(map),
      first: async (where, orderBy = { id: 'asc' }) => {
        const r = await d().findFirst({ where, orderBy, ...include });
        return r ? map(r) : null;
      },
      insert: async (row) => {
        const t = this.now();
        const data: Obj = {
          ...(stamps === 'both' ? { createdAt: t, updatedAt: t } : {}),
          ...(stamps === 'created' ? { createdAt: t } : {}),
          ...(row as Obj),
          id: (row as { id?: string }).id ?? uuidv7(),
        };
        try {
          return map(await d().create({ data: write(data, 'create'), ...include }));
        } catch (e) {
          translate(e, model);
        }
      },
      update: async (id, patch) => {
        const data: Obj = { ...(patch as Obj) };
        delete data.id;
        delete data.createdAt;
        if (stamps === 'both') data.updatedAt = this.now();
        try {
          return map(await d().update({ where: { id }, data: write(data, 'update'), ...include }));
        } catch (e) {
          translate(e, model, id);
        }
      },
    };
  }

  /** Raw tables for the seed and the tests (see ../tables.ts). */
  get tables(): PrismaTables {
    return (this.#tables ??= createTables(this));
  }
  #tables: PrismaTables | undefined;

  get repositories(): Repositories {
    return (this.#repos ??= createPrismaRepositories(this));
  }
  #repos: Repositories | undefined;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

/** Staff roles live in StaffUserRole -> Role; written as a set of role keys. */
function staffWrite(data: Obj, mode: 'create' | 'update'): Obj {
  const { roles, ...rest } = data;
  if (roles === undefined) return rest;
  const create = (roles as string[]).map((key) => ({
    role: { connectOrCreate: { where: { key }, create: { key, name: key } } },
  }));
  // An update replaces the whole set, as the in-memory row does.
  return { ...rest, roles: mode === 'create' ? { create } : { deleteMany: {}, create } };
}

function agreementTables(s: PrismaStore) {
  const strip = (d: Obj) => {
    const data = { ...d };
    delete data.kind;
    return data;
  };
  const contractor = s.table<NurseAgreementRow>(
    'contractorAgreement',
    (r) => ({ ...pick<NurseAgreementRow>(r, K.agreement), kind: 'CONTRACTOR' }),
    { stamps: 'both', write: strip },
  );
  const privacy = s.table<NurseAgreementRow>(
    'privacyAcknowledgement',
    (r) => ({ ...pick<NurseAgreementRow>(r, K.agreement), kind: 'PRIVACY' }),
    { stamps: 'both', write: strip },
  );
  const byInsertion = (rows: NurseAgreementRow[]) => rows.sort((a, b) => (a.id < b.id ? -1 : 1));
  return {
    contractor,
    privacy,
    all: async () => byInsertion([...(await contractor.all()), ...(await privacy.all())]),
    get: async (id: string) => (await contractor.get(id)) ?? (await privacy.get(id)),
    insert: (row: NewRow<NurseAgreementRow>) =>
      (row.kind === 'CONTRACTOR' ? contractor : privacy).insert(row),
    update: async (id: string, patch: Patch<NurseAgreementRow>) => {
      if (await contractor.get(id)) return contractor.update(id, patch);
      return privacy.update(id, patch);
    },
    byInsertion,
  };
}

function createTables(s: PrismaStore) {
  const agreements = agreementTables(s);
  return {
    staffUsers: s.table<StaffUserRow>('staffUser', toStaffUser, {
      stamps: 'both',
      include: STAFF_INCLUDE,
      write: staffWrite,
    }),
    portalAccounts: s.table<PortalAccountRow>('portalAccount', (r) => pick(r, K.portalAccount), {
      stamps: 'both',
    }),
    staffSessions: s.table<SessionRow>('staffSession', (r) => pick(r, K.session)),
    portalSessions: s.table<SessionRow>('portalSession', (r) => pick(r, K.session)),
    portalTrustedDevices: s.table<TrustedDeviceRow>('portalTrustedDevice', (r) =>
      pick(r, K.trustedDevice),
    ),
    emailVerifications: s.table<EmailVerificationRow>(
      'emailVerificationToken',
      (r) => pick(r, K.emailVerification),
      { stamps: 'created' },
    ),
    zones: s.table<ZoneRow>('zone', (r) => pick(r, K.zone), { stamps: 'both' }),
    opsLead: s.table<Lead>('lead', (r) => r as unknown as Lead, { stamps: 'both' }),
    opsReferral: s.table<Referral>('referral', (r) => r as unknown as Referral, { stamps: 'both' }),
    partners: s.table<ReferralPartner>('referralPartner', (r) => r as unknown as ReferralPartner, {
      stamps: 'both',
    }),
    partnerContacts: s.table<PartnerContact>(
      'partnerContact',
      (r) => r as unknown as PartnerContact,
      { stamps: 'both' },
    ),
    points: s.table<PointsLedger>('pointsLedger', (r) => r as unknown as PointsLedger),
    opsFamilyPayerContact: s.table<FamilyPayerContact>(
      'familyPayerContact',
      (r) => r as unknown as FamilyPayerContact,
      { stamps: 'both' },
    ),
    opsBusinessHoursCalendar: s.table<BusinessHoursCalendar>(
      'businessHoursCalendar',
      (r) => r as unknown as BusinessHoursCalendar,
      { stamps: 'both' },
    ),
    opsHolidayCalendar: s.table<HolidayCalendar>(
      'holidayCalendar',
      (r) => r as unknown as HolidayCalendar,
      { stamps: 'both' },
    ),
    opsZipAllowlist: s.table<ZipAllowlist>('zipAllowlist', (r) => r as unknown as ZipAllowlist, {
      stamps: 'both',
    }),
    opsComplexityBandConfig: s.table<ComplexityBandConfig>(
      'complexityBandConfig',
      (r) => r as unknown as ComplexityBandConfig,
      { stamps: 'both' },
    ),
    opsRateTable: s.table<RateTable>('rateTable', (r) => r as unknown as RateTable, {
      stamps: 'both',
    }),
    opsRateVersion: s.table<RateVersion>('rateVersion', (r) => r as unknown as RateVersion, {
      stamps: 'created',
    }),
    opsQuote: s.table<Quote>('quote', (r) => r as unknown as Quote, { stamps: 'both' }),
    opsQuoteVersion: s.table<QuoteVersion>('quoteVersion', (r) => r as unknown as QuoteVersion, {
      stamps: 'created',
    }),
    opsAgreement: s.table<Agreement>('agreement', (r) => r as unknown as Agreement, {
      stamps: 'both',
    }),
    opsRateSheet: s.table<RateSheet>('rateSheet', (r) => r as unknown as RateSheet, {
      stamps: 'created',
    }),
    opsChangeOrder: s.table<ChangeOrder>('changeOrder', (r) => r as unknown as ChangeOrder, {
      stamps: 'both',
    }),
    opsRetainerWallet: s.table<RetainerWallet>(
      'retainerWallet',
      (r) => r as unknown as RetainerWallet,
      { stamps: 'both' },
    ),
    opsLedgerEntry: s.table<LedgerEntry>('ledgerEntry', (r) => r as unknown as LedgerEntry, {
      stamps: 'created',
    }),
    opsPayment: s.table<Payment>('payment', (r) => r as unknown as Payment, { stamps: 'both' }),
    configChanges: s.table<ConfigChangeRequest>(
      'configChangeRequest',
      (r) => r as unknown as ConfigChangeRequest,
      { stamps: 'both' },
    ),
    reconciliations: s.table<ReconciliationDraft>(
      'reconciliationDraft',
      (r) => r as unknown as ReconciliationDraft,
      {
        stamps: 'both',
        write: (data) =>
          Object.hasOwn(data, 'summary') ? { ...data, summary: nullableJson(data.summary) } : data,
      },
    ),
    invoices: s.table<Invoice>('invoice', (r) => r as unknown as Invoice, { stamps: 'both' }),
    opsNteCap: s.table<NteCap>('nteCap', (r) => r as unknown as NteCap, { stamps: 'both' }),
    capRequests: s.table<NteIncreaseRequest>(
      'nteIncreaseRequest',
      (r) => r as unknown as NteIncreaseRequest,
      { stamps: 'both' },
    ),
    households: s.table<HouseholdRow>('household', toHousehold, { stamps: 'both' }),
    members: s.table<MemberRow>('member', (r) => pick(r, K.member), { stamps: 'both' }),
    episodes: s.table<EpisodeRow>('episode', (r) => pick(r, K.episode), { stamps: 'both' }),
    channels: s.table<EpisodeChannelRow>('episodeChannel', (r) => pick(r, K.channel), {
      stamps: 'created',
    }),
    messages: s.table<ChannelMessageRow>('channelMessage', (r) => pick(r, K.message), {
      stamps: 'created',
    }),
    nurses: s.table<NurseProfileRow>('nurseProfile', (r) => pick(r, K.nurse), {
      stamps: 'both',
    }),
    credentials: s.table<CredentialRow>('credential', (r) => pick(r, K.credential), {
      stamps: 'both',
    }),
    credentialDocuments: s.table<CredentialDocumentRow>('credentialDocument', (r) =>
      pick(r, K.credentialDocument),
    ),
    credentialAlerts: s.table<CredentialAlertRow>('credentialAlert', (r) =>
      pick(r, K.credentialAlert),
    ),
    taxForms: s.table<TaxFormDocumentRow>('taxFormDocument', (r) => pick(r, K.taxForm)),
    agreements,
    checklistTemplates: s.table<ChecklistTemplateRow>(
      'checklistTemplate',
      (r) => pick(r, K.checklistTemplate),
      { stamps: 'both' },
    ),
    shifts: s.table<ShiftRow>('shift', (r) => pick(r, K.shift), { stamps: 'both' }),
    assignments: s.table<ShiftAssignmentRow>('shiftAssignment', (r) => pick(r, K.assignment), {
      stamps: 'both',
    }),
    clockEvents: s.table<ClockEventRow>('clockEvent', toClockEvent, { stamps: 'created' }),
    completions: s.table<ChecklistCompletionRow>('checklistCompletion', (r) =>
      pick(r, K.completion),
    ),
    geoExceptions: s.table<GeoExceptionRow>('geoException', (r) => pick(r, K.geoException), {
      stamps: 'both',
    }),
    timesheets: s.table<TimesheetRow>('timesheet', (r) => pick(r, K.timesheet), {
      stamps: 'both',
    }),
    approvals: s.table<TimesheetApprovalRow>('timesheetApproval', (r) => pick(r, K.approval)),
    payouts: s.table<PayoutRow>('payout', (r) => pick(r, K.payout), { stamps: 'both' }),
    payoutItems: s.table<PayoutItemRow>('payoutItem', (r) => pick(r, K.payoutItem), {
      stamps: 'created',
    }),
    remittances: s.table<RemittanceRow>('remittance', (r) => pick(r, K.remittance)),
    tasks: s.table<TaskRow>('task', (r) => pick(r, K.task), { stamps: 'both' }),
    audit: s.table<AuditLogRow>('auditLog', (r) => pick(r, K.audit), {
      write: (d) => ({ ...d, before: nullableJson(d.before), after: nullableJson(d.after) }),
    }),
    settings: {
      list: async (): Promise<SystemSettingRow[]> =>
        (await s.delegate('systemSetting').findMany({ orderBy: { key: 'asc' } })).map((r) => ({
          key: r.key as string,
          value: r.value,
          description: r.description as string,
        })),
      upsert: async (row: SystemSettingRow): Promise<void> => {
        const value = requiredJson(row.value);
        await s.delegate('systemSetting').upsert({
          where: { key: row.key },
          create: { key: row.key, value, description: row.description, updatedAt: s.now() },
          update: { value, description: row.description, updatedAt: s.now() },
        });
      },
    },
  };
}

export type PrismaTables = ReturnType<typeof createTables> & DataTables;

// ---------------------------------------------------------------------------
// Repositories
// ---------------------------------------------------------------------------

const lowerEq = (email: string) => ({ equals: email, mode: 'insensitive' as const });

function createPrismaRepositories(s: PrismaStore): Repositories {
  const t = s.tables;
  const sessions = (table: typeof t.staffSessions) => ({
    insert: table.insert,
    update: table.update,
    findByTokenHash: (tokenHash: string) => table.first({ tokenHash }),
    revokeAllForAccount: async (accountId: string, at: Date) => {
      for (const r of await table.find({ accountId, revokedAt: null })) {
        await table.update(r.id, { revokedAt: at });
      }
    },
  });
  const episodeInclude = { household: true, member: true } as const;
  const episodeView = (r: Obj) => ({
    episode: pick<EpisodeRow>(r, K.episode),
    household: toHousehold(r.household as Obj),
    member: pick<MemberRow>(r.member as Obj, K.member),
  });

  return {
    staffUsers: {
      insert: t.staffUsers.insert,
      update: t.staffUsers.update,
      get: t.staffUsers.get,
      findByEmail: (email) => t.staffUsers.first({ email: lowerEq(email) }),
      list: t.staffUsers.all,
    },
    portalAccounts: {
      insert: t.portalAccounts.insert,
      update: t.portalAccounts.update,
      get: t.portalAccounts.get,
      findByEmail: (email) => t.portalAccounts.first({ email: lowerEq(email) }),
      findByGoogleSubject: (googleSubject) => t.portalAccounts.first({ googleSubject }),
      findByPendingEmail: (email) => t.portalAccounts.first({ pendingEmail: lowerEq(email) }),
    },
    staffSessions: sessions(t.staffSessions),
    portalSessions: sessions(t.portalSessions),
    portalTrustedDevices: {
      insert: t.portalTrustedDevices.insert,
      update: t.portalTrustedDevices.update,
      findByTokenHash: (tokenHash) => t.portalTrustedDevices.first({ tokenHash }),
      listByAccount: (accountId) =>
        t.portalTrustedDevices.find({ accountId }, [{ createdAt: 'asc' }, { id: 'asc' }]),
      revokeAllForAccount: async (accountId, at) => {
        for (const r of await t.portalTrustedDevices.find({ accountId, revokedAt: null })) {
          await t.portalTrustedDevices.update(r.id, { revokedAt: at });
        }
      },
    },
    emailVerifications: {
      insert: t.emailVerifications.insert,
      update: t.emailVerifications.update,
      findByTokenHash: (tokenHash) => t.emailVerifications.first({ tokenHash }),
      listOpenForAccount: (portalAccountId) =>
        t.emailVerifications.find({ portalAccountId, usedAt: null }),
    },
    management: {
      configChanges: t.configChanges,
      reconciliations: t.reconciliations,
      invoices: t.invoices,
    },
    operations: {
      allocateCode: async (kind, timeZone, at) => {
        for (;;) {
          const code = await allocateRecordId(s.db(), kind, timeZone, at);
          const existing =
            kind === 'episode'
              ? await t.episodes.first({ episodeCode: code })
              : await t.opsReferral.first({ referralCode: code });
          if (!existing) return code;
        }
      },
      households: t.households,
      members: t.members,
      episodes: t.episodes,
      leads: t.opsLead,
      referrals: t.opsReferral,
      partners: t.partners,
      partnerContacts: t.partnerContacts,
      points: t.points,
      contacts: t.opsFamilyPayerContact,
      hours: t.opsBusinessHoursCalendar,
      holidays: {
        ...t.opsHolidayCalendar,
        remove: async (id) => {
          await s.db().holidayCalendar.delete({ where: { id } });
        },
      },
      postalCodes: t.opsZipAllowlist,
      bands: t.opsComplexityBandConfig,
      rateTables: t.opsRateTable,
      rateVersions: t.opsRateVersion,
      quotes: t.opsQuote,
      versions: t.opsQuoteVersion,
      agreements: t.opsAgreement,
      sheets: t.opsRateSheet,
      changeOrders: t.opsChangeOrder,
      wallets: t.opsRetainerWallet,
      ledger: t.opsLedgerEntry,
      payments: t.opsPayment,
      caps: t.opsNteCap,
      capRequests: t.capRequests,
    },
    episodes: {
      get: async (id) => {
        const r = await s
          .delegate('episode')
          .findUnique({ where: { id }, include: episodeInclude });
        return r ? episodeView(r) : null;
      },
      list: async (householdId) =>
        (
          await s.delegate('episode').findMany({
            where: householdId ? { householdId } : {},
            orderBy: { id: 'asc' },
            include: episodeInclude,
          })
        ).map(episodeView),
    },
    channels: {
      getChannelForEpisode: (episodeId) => t.channels.first({ episodeId }),
      createChannel: (episodeId) => t.channels.insert({ episodeId }),
      listMessages: (channelId, audience = 'TEAM') =>
        t.messages.find({ channelId, audience }, [{ createdAt: 'asc' }, { id: 'asc' }]),
      insertMessage: t.messages.insert,
    },
    nurses: {
      insert: t.nurses.insert,
      update: t.nurses.update,
      get: t.nurses.get,
      findByPortalAccountId: (portalAccountId) => t.nurses.first({ portalAccountId }),
      // Same collation as the in-memory store (JavaScript localeCompare).
      list: async () =>
        (await t.nurses.all()).sort((a, b) => a.legalName.localeCompare(b.legalName)),
      listZones: t.zones.all,
      getZone: t.zones.get,
    },
    credentials: {
      insert: t.credentials.insert,
      update: t.credentials.update,
      get: t.credentials.get,
      listByNurse: (nurseId) => t.credentials.find({ nurseId }),
      listWithExpiry: () => t.credentials.find({ expiresOn: { not: null } }),
      listDocuments: (credentialId) =>
        t.credentialDocuments.find({ credentialId }, [{ uploadedAt: 'asc' }, { id: 'asc' }]),
      insertDocument: t.credentialDocuments.insert,
      updateDocument: t.credentialDocuments.update,
      listAlerts: (credentialId) => t.credentialAlerts.find({ credentialId }),
      insertAlert: t.credentialAlerts.insert,
    },
    taxForms: {
      insert: t.taxForms.insert,
      update: t.taxForms.update,
      listByNurse: (nurseId) =>
        t.taxForms.find({ nurseId }, [{ uploadedAt: 'asc' }, { id: 'asc' }]),
    },
    agreements: {
      insert: t.agreements.insert,
      update: t.agreements.update,
      listByNurse: async (nurseId, kind) => {
        const rows = [
          ...(kind === 'PRIVACY' ? [] : await t.agreements.contractor.find({ nurseId })),
          ...(kind === 'CONTRACTOR' ? [] : await t.agreements.privacy.find({ nurseId })),
        ];
        return t.agreements
          .byInsertion(rows)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      },
      findByEnvelopeId: async (envelopeId) =>
        (await t.agreements.contractor.first({ envelopeId })) ??
        (await t.agreements.privacy.first({ envelopeId })),
    },
    shifts: {
      insert: t.shifts.insert,
      update: t.shifts.update,
      get: (id) => t.shifts.first({ id, deletedAt: null }),
      listByEpisode: (episodeId) =>
        t.shifts.find({ episodeId, deletedAt: null }, [{ startsAt: 'asc' }, { id: 'asc' }]),
      listByIds: (ids) =>
        t.shifts.find({ id: { in: [...ids] }, deletedAt: null }, [
          { startsAt: 'asc' },
          { id: 'asc' },
        ]),
      list: (filter = {}) =>
        t.shifts.find(
          {
            deletedAt: null,
            ...(filter.from !== undefined ? { endsAt: { gt: filter.from } } : {}),
            ...(filter.to !== undefined ? { startsAt: { lt: filter.to } } : {}),
          },
          [{ startsAt: 'asc' }, { id: 'asc' }],
        ),
      getChecklistTemplate: t.checklistTemplates.get,
      getDefaultChecklistTemplate: () =>
        t.checklistTemplates.first({}, [{ version: 'desc' }, { id: 'asc' }]),
    },
    assignments: {
      insert: t.assignments.insert,
      update: t.assignments.update,
      get: t.assignments.get,
      listByShift: (shiftId) => t.assignments.find({ shiftId }),
      listByShifts: (ids) => t.assignments.find({ shiftId: { in: [...ids] } }),
      listByNurse: (nurseId) => t.assignments.find({ nurseId }),
    },
    clock: {
      listEvents: (shiftId) => t.clockEvents.find({ shiftId }, [{ at: 'asc' }, { id: 'asc' }]),
      insertEvent: t.clockEvents.insert,
      listCompletions: (shiftId) => t.completions.find({ shiftId }),
      insertCompletion: t.completions.insert,
    },
    geoExceptions: {
      insert: (row) => t.geoExceptions.insert(row),
      update: t.geoExceptions.update,
      get: t.geoExceptions.get,
      listByShift: (shiftId) => t.geoExceptions.find({ shiftId }),
      list: (filter = {}) =>
        t.geoExceptions.find(filter.status === undefined ? {} : { status: filter.status }, [
          { createdAt: 'asc' },
          { id: 'asc' },
        ]),
    },
    timesheets: {
      insert: t.timesheets.insert,
      update: t.timesheets.update,
      get: t.timesheets.get,
      findByShift: (shiftId) => t.timesheets.first({ shiftId }),
      listByNurse: (nurseId) =>
        t.timesheets.find({ nurseId }, [{ createdAt: 'asc' }, { id: 'asc' }]),
      list: (filter = {}) =>
        t.timesheets.find(
          filter.status === undefined ? {} : { status: { in: [...filter.status] } },
          [{ createdAt: 'asc' }, { id: 'asc' }],
        ),
      listApprovals: (timesheetId) =>
        t.approvals.find({ timesheetId }, [{ at: 'asc' }, { id: 'asc' }]),
      insertApproval: t.approvals.insert,
      updateApproval: t.approvals.update,
    },
    payouts: {
      insert: t.payouts.insert,
      update: t.payouts.update,
      get: t.payouts.get,
      findByNurseAndPeriod: (nurseId, periodStart) => t.payouts.first({ nurseId, periodStart }),
      listByNurse: (nurseId) =>
        t.payouts.find({ nurseId }, [{ periodStart: 'desc' }, { id: 'desc' }]),
      list: (filter = {}) =>
        t.payouts.find(
          {
            ...(filter.periodStart !== undefined ? { periodStart: filter.periodStart } : {}),
            ...(filter.status !== undefined ? { status: { in: [...filter.status] } } : {}),
          },
          [{ periodStart: 'asc' }, { id: 'asc' }],
        ),
      listItems: (payoutId) => t.payoutItems.find({ payoutId }),
      replaceItems: async (payoutId, items) => {
        await s.delegate('payoutItem').deleteMany({ where: { payoutId } });
        const out: PayoutItemRow[] = [];
        for (const i of items) {
          out.push(
            await t.payoutItems.insert({
              payoutId,
              timesheetId: i.timesheetId,
              amountCents: i.amountCents,
            }),
          );
        }
        return out;
      },
      findRemittance: (payoutId) => t.remittances.first({ payoutId }),
      insertRemittance: t.remittances.insert,
    },
    tasks: {
      insert: t.tasks.insert,
      update: t.tasks.update,
      get: t.tasks.get,
      list: (filter = {}) =>
        t.tasks.find(
          {
            ...(filter.status !== undefined ? { status: { in: [...filter.status] } } : {}),
            ...(filter.ownerId !== undefined ? { ownerId: filter.ownerId } : {}),
            ...(filter.nurseId !== undefined ? { nurseId: filter.nurseId } : {}),
            ...(filter.geoExceptionId !== undefined
              ? { geoExceptionId: filter.geoExceptionId }
              : {}),
          },
          [{ createdAt: 'asc' }, { id: 'asc' }],
        ),
    },
    audit: {
      append: (r) => t.audit.insert({ ...r, occurredAt: r.occurredAt ?? s.now() }),
      list: async (filter = {}) => {
        const where = {
          ...(filter.entityType !== undefined ? { entityType: filter.entityType } : {}),
          ...(filter.entityId !== undefined ? { entityId: filter.entityId } : {}),
          ...(filter.actorStaffId !== undefined ? { actorStaffId: filter.actorStaffId } : {}),
          ...(filter.actorPortalAccountId !== undefined
            ? { actorPortalAccountId: filter.actorPortalAccountId }
            : {}),
          ...(filter.action !== undefined ? { action: filter.action } : {}),
        };
        const rows = await s.delegate('auditLog').findMany({
          where,
          orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
          ...(filter.limit !== undefined ? { take: filter.limit } : {}),
        });
        return rows.map((r) => pick<AuditLogRow>(r, K.audit));
      },
    },
    settings: t.settings,
    goLiveGate: {
      list: async (): Promise<GoLiveGateRow[]> =>
        (await s.delegate('goLiveGate').findMany({ orderBy: { itemKey: 'asc' } })).map((r) => ({
          itemKey: String(r.itemKey).toLowerCase().replaceAll('_', '-'),
          status: r.status as GoLiveGateRow['status'],
        })),
    },
    transaction: (fn) => s.transaction(fn),
  };
}
