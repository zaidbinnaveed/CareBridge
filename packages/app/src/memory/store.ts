/**
 * In-memory implementation of every repository (Phase 1 runs on these until
 * Stage 6 adds Postgres). Behaviour the database will enforce is enforced
 * here too, so tests written against memory hold against Postgres:
 *   - unique keys (emails, envelope IDs, one timesheet per shift, ...),
 *   - one current assignment per shift (partial unique index),
 *   - an append-only audit log,
 *   - atomic transactions: a snapshot is taken and restored if the callback
 *     throws. Transactions are serialized with a lock (the store is shared by
 *     every request in the process); nested calls join the outer one.
 */
import { formatRecordId, yearInTimeZone } from '@carebridge/domain';
import type { ConfigChangeRequest, Invoice, ReconciliationDraft } from '@carebridge/db';
import type {
  Agreement,
  BusinessHoursCalendar,
  ChangeOrder,
  ComplexityBandConfig,
  FamilyPayerContact,
  HolidayCalendar,
  Lead,
  LedgerEntry,
  NteCap,
  NteIncreaseRequest,
  Payment,
  Quote,
  QuoteVersion,
  RateSheet,
  RateTable,
  RateVersion,
  Referral,
  ReferralPartner,
  PartnerContact,
  PointsLedger,
  RetainerWallet,
  ZipAllowlist,
} from '@carebridge/db';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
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
  TrustedDeviceRow,
  ShiftAssignmentRow,
  ShiftRow,
  StaffUserRow,
  SystemSettingRow,
  TaskRow,
  TaxFormDocumentRow,
  TimesheetApprovalRow,
  TimesheetRow,
  ZoneRow,
} from '../records.ts';
import type { NewRow, Patch, Repositories } from '../repositories.ts';
import type { DataTable, DataTables } from '../tables.ts';
import { NotFoundError, ConflictError } from '../errors.ts';

type Row = { readonly id: string };

/** Deep copy that keeps Dates as Dates (rows hold only plain data). */
function clone<T>(value: T): T {
  return structuredClone(value);
}

class Table<T extends Row> {
  rows = new Map<string, T>();
  readonly name: string;
  readonly #now: () => Date;
  /** Returns a problem when `candidate` would break a unique key or CHECK. */
  readonly #unique: (candidate: T, existing: readonly T[]) => string | null;
  constructor(
    name: string,
    now: () => Date,
    unique: (candidate: T, existing: readonly T[]) => string | null = () => null,
  ) {
    this.name = name;
    this.#now = now;
    this.#unique = unique;
  }

  get(id: string): T | null {
    const r = this.rows.get(id);
    return r ? clone(r) : null;
  }

  all(): T[] {
    return [...this.rows.values()].map(clone);
  }

  where(pred: (r: T) => boolean): T[] {
    return [...this.rows.values()].filter(pred).map(clone);
  }

  first(pred: (r: T) => boolean): T | null {
    for (const r of this.rows.values()) if (pred(r)) return clone(r);
    return null;
  }

  insert(input: NewRow<T>): T {
    const t = this.#now();
    const stamps =
      this.stamps === 'both'
        ? { createdAt: t, updatedAt: t }
        : this.stamps === 'created'
          ? { createdAt: t }
          : {};
    const row = {
      ...stamps,
      ...clone(input),
      id: (input as { id?: string }).id ?? randomUUID(),
    } as unknown as T;
    this.check(row);
    this.rows.set(row.id, clone(row));
    return clone(row);
  }

  update(id: string, patch: Patch<T>): T {
    const current = this.rows.get(id);
    if (!current) throw new NotFoundError(`${this.name} ${id} not found`);
    const next = {
      ...current,
      ...clone(patch),
      id,
      ...(this.stamps === 'both' ? { updatedAt: this.#now() } : {}),
    } as T;
    this.check(next);
    this.rows.set(id, clone(next));
    return clone(next);
  }

  delete(id: string): void {
    this.rows.delete(id);
  }

  private check(row: T): void {
    const others = [...this.rows.values()].filter((r) => r.id !== row.id);
    const problem = this.#unique(row, others);
    if (problem) throw new ConflictError(`${this.name}: ${problem}`);
  }

  /** Which timestamps the table fills in on insert/update (like @default(now()) / @updatedAt). */
  stamps: 'both' | 'created' | 'none' = 'none';
  withTimestamps(): this {
    this.stamps = 'both';
    return this;
  }
  withCreatedAt(): this {
    this.stamps = 'created';
    return this;
  }
}

const uniqueBy =
  <T>(label: string, key: (r: T) => string | null | undefined) =>
  (c: T, existing: readonly T[]): string | null => {
    const k = key(c);
    if (k === null || k === undefined) return null;
    return existing.some((e) => key(e) === k) ? `duplicate ${label} ${k}` : null;
  };

const both =
  <T>(...checks: ((c: T, e: readonly T[]) => string | null)[]) =>
  (c: T, e: readonly T[]) => {
    for (const check of checks) {
      const p = check(c, e);
      if (p) return p;
    }
    return null;
  };

const lower = (s: string) => s.toLowerCase();
const byDate =
  <T>(key: (r: T) => Date) =>
  (a: T, b: T) =>
    key(a).getTime() - key(b).getTime();

export interface MemoryStoreOptions {
  readonly now?: () => Date;
}

/** Raw tables; the seed and tests write them directly, services use `repositories`. */
export class MemoryStore {
  readonly now: () => Date;
  readonly t;
  readonly #als = new AsyncLocalStorage<true>();
  #lock: Promise<unknown> = Promise.resolve();

  constructor(options: MemoryStoreOptions = {}) {
    this.now = options.now ?? (() => new Date());
    const now = () => this.now();
    this.t = {
      staffUsers: new Table<StaffUserRow>(
        'StaffUser',
        now,
        uniqueBy('email', (r) => lower(r.email)),
      ).withTimestamps(),
      portalAccounts: new Table<PortalAccountRow>(
        'PortalAccount',
        now,
        uniqueBy('email', (r) => lower(r.email)),
      ).withTimestamps(),
      staffSessions: new Table<SessionRow>(
        'StaffSession',
        now,
        uniqueBy('token', (r) => r.tokenHash),
      ),
      portalSessions: new Table<SessionRow>(
        'PortalSession',
        now,
        uniqueBy('token', (r) => r.tokenHash),
      ),
      portalTrustedDevices: new Table<TrustedDeviceRow>(
        'PortalTrustedDevice',
        now,
        uniqueBy('token', (r) => r.tokenHash),
      ),
      emailVerifications: new Table<EmailVerificationRow>(
        'EmailVerification',
        now,
        uniqueBy('token', (r) => r.tokenHash),
      ).withCreatedAt(),
      households: new Table<HouseholdRow>('Household', now).withTimestamps(),
      members: new Table<MemberRow>(
        'Member',
        now,
        uniqueBy('workingId', (r) => r.workingId),
      ).withTimestamps(),
      episodes: new Table<EpisodeRow>(
        'Episode',
        now,
        uniqueBy('episodeCode', (r) => r.episodeCode),
      ).withTimestamps(),
      operationsSequence: new Map<string, number>(),
      opsLead: new Table<Lead>('Lead', now).withTimestamps(),
      opsReferral: new Table<Referral>('Referral', now).withTimestamps(),
      partners: new Table<ReferralPartner>(
        'ReferralPartner',
        now,
        uniqueBy('name', (r) => r.name),
      ).withTimestamps(),
      partnerContacts: new Table<PartnerContact>('PartnerContact', now).withTimestamps(),
      points: new Table<PointsLedger>('PointsLedger', now),
      opsFamilyPayerContact: new Table<FamilyPayerContact>(
        'FamilyPayerContact',
        now,
      ).withTimestamps(),
      opsBusinessHoursCalendar: new Table<BusinessHoursCalendar>(
        'BusinessHoursCalendar',
        now,
      ).withTimestamps(),
      opsHolidayCalendar: new Table<HolidayCalendar>('HolidayCalendar', now).withTimestamps(),
      opsZipAllowlist: new Table<ZipAllowlist>('ZipAllowlist', now).withTimestamps(),
      opsComplexityBandConfig: new Table<ComplexityBandConfig>(
        'ComplexityBandConfig',
        now,
      ).withTimestamps(),
      opsRateTable: new Table<RateTable>('RateTable', now).withTimestamps(),
      opsRateVersion: new Table<RateVersion>('RateVersion', now).withCreatedAt(),
      opsQuote: new Table<Quote>('Quote', now).withTimestamps(),
      opsQuoteVersion: new Table<QuoteVersion>('QuoteVersion', now).withCreatedAt(),
      opsAgreement: new Table<Agreement>('Agreement', now).withTimestamps(),
      opsRateSheet: new Table<RateSheet>('RateSheet', now).withCreatedAt(),
      opsChangeOrder: new Table<ChangeOrder>('ChangeOrder', now).withTimestamps(),
      opsRetainerWallet: new Table<RetainerWallet>('RetainerWallet', now).withTimestamps(),
      opsLedgerEntry: new Table<LedgerEntry>('LedgerEntry', now).withCreatedAt(),
      opsPayment: new Table<Payment>('Payment', now).withTimestamps(),
      configChanges: new Table<ConfigChangeRequest>('ConfigChangeRequest', now).withTimestamps(),
      reconciliations: new Table<ReconciliationDraft>(
        'ReconciliationDraft',
        now,
        uniqueBy('periodStart', (r) => r.periodStart.toISOString()),
      ).withTimestamps(),
      invoices: new Table<Invoice>(
        'Invoice',
        now,
        uniqueBy('invoiceNumber', (r) => r.invoiceNumber),
      ).withTimestamps(),
      opsNteCap: new Table<NteCap>('NteCap', now).withTimestamps(),
      capRequests: new Table<NteIncreaseRequest>('NteIncreaseRequest', now).withTimestamps(),
      channels: new Table<EpisodeChannelRow>(
        'EpisodeChannel',
        now,
        uniqueBy('episode', (r) => r.episodeId),
      ).withCreatedAt(),
      messages: new Table<ChannelMessageRow>('ChannelMessage', now, (c) =>
        (c.authorStaffId === null) === (c.authorPortalAccountId === null)
          ? 'exactly one author is required'
          : null,
      ).withCreatedAt(),
      zones: new Table<ZoneRow>('Zone', now),
      nurses: new Table<NurseProfileRow>(
        'NurseProfile',
        now,
        uniqueBy('portalAccountId', (r) => r.portalAccountId),
      ).withTimestamps(),
      credentials: new Table<CredentialRow>(
        'Credential',
        now,
        uniqueBy('nurse+type', (r) => `${r.nurseId}|${r.type}`),
      ).withTimestamps(),
      credentialDocuments: new Table<CredentialDocumentRow>(
        'CredentialDocument',
        now,
        uniqueBy('storageKey', (r) => r.storageKey),
      ),
      credentialAlerts: new Table<CredentialAlertRow>(
        'CredentialAlert',
        now,
        both(
          uniqueBy('alert', (r) => `${r.credentialId}|${r.threshold}|${r.expiresOn.toISOString()}`),
          (c) => ([60, 30, 14].includes(c.threshold) ? null : 'threshold must be 60, 30 or 14'),
        ),
      ),
      taxForms: new Table<TaxFormDocumentRow>(
        'TaxFormDocument',
        now,
        uniqueBy('storageKey', (r) => r.storageKey),
      ),
      agreements: new Table<NurseAgreementRow>(
        'NurseAgreement',
        now,
        uniqueBy('envelopeId', (r) => r.envelopeId),
      ).withTimestamps(),
      checklistTemplates: new Table<ChecklistTemplateRow>('ChecklistTemplate', now),
      shifts: new Table<ShiftRow>('Shift', now, (c) => {
        const minutes = (c.endsAt.getTime() - c.startsAt.getTime()) / 60_000;
        return minutes >= 480 && minutes <= 960 ? null : 'shift must be 8 to 16 hours (BR-6)';
      }).withTimestamps(),
      assignments: new Table<ShiftAssignmentRow>('ShiftAssignment', now, (c, existing) =>
        c.status === 'ASSIGNED' &&
        existing.some((e) => e.shiftId === c.shiftId && e.status === 'ASSIGNED')
          ? 'the shift already has a current assignment'
          : null,
      ).withTimestamps(),
      clockEvents: new Table<ClockEventRow>(
        'ClockEvent',
        now,
        uniqueBy('geoExceptionId', (r) => r.geoExceptionId),
      ).withCreatedAt(),
      completions: new Table<ChecklistCompletionRow>(
        'ChecklistCompletion',
        now,
        uniqueBy('item', (r) => `${r.shiftId}|${r.itemKey}`),
      ),
      geoExceptions: new Table<GeoExceptionRow>('GeoException', now).withTimestamps(),
      timesheets: new Table<TimesheetRow>(
        'Timesheet',
        now,
        uniqueBy('shiftId', (r) => r.shiftId),
      ).withTimestamps(),
      approvals: new Table<TimesheetApprovalRow>('TimesheetApproval', now),
      payouts: new Table<PayoutRow>(
        'Payout',
        now,
        both(
          uniqueBy('nurse+period', (r) => `${r.nurseId}|${r.periodStart.toISOString()}`),
          uniqueBy('railReference', (r) => r.railReference),
          (c) => (c.totalCents >= 0 ? null : 'totalCents must not be negative'),
        ),
      ).withTimestamps(),
      payoutItems: new Table<PayoutItemRow>(
        'PayoutItem',
        now,
        uniqueBy('timesheetId', (r) => r.timesheetId),
      ).withCreatedAt(),
      remittances: new Table<RemittanceRow>(
        'Remittance',
        now,
        uniqueBy('payoutId', (r) => r.payoutId),
      ),
      tasks: new Table<TaskRow>(
        'Task',
        now,
        uniqueBy('geoExceptionId', (r) => r.geoExceptionId),
      ).withTimestamps(),
      audit: new Table<AuditLogRow>('AuditLog', now),
      settings: new Map<string, SystemSettingRow>(),
      goLiveGate: new Map<string, GoLiveGateRow>(),
    };
  }

  /** Snapshot of every table (used for transaction rollback). */
  #snapshot() {
    const out: Record<string, unknown> = {};
    for (const [name, table] of Object.entries(this.t)) {
      out[name] = clone(table instanceof Table ? table.rows : table);
    }
    return out;
  }

  #restore(snapshot: Record<string, unknown>): void {
    for (const [name, table] of Object.entries(this.t)) {
      if (table instanceof Table) table.rows = snapshot[name] as Map<string, never>;
      else {
        table.clear();
        for (const [k, v] of snapshot[name] as Map<string, never>) table.set(k, v);
      }
    }
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    if (this.#als.getStore()) return fn();
    const run = async () => {
      const snapshot = this.#snapshot();
      try {
        return await this.#als.run(true, fn);
      } catch (error) {
        // A rolled-back write never happened, so its audit entry goes with it
        // (as in Postgres, where both sit in the same transaction).
        this.#restore(snapshot);
        throw error;
      }
    };
    const result = this.#lock.then(run, run);
    this.#lock = result.catch(() => undefined);
    return result;
  }

  get repositories(): Repositories {
    return createMemoryRepositories(this);
  }

  /** The same raw-table view the Postgres store offers (seed and tests; see ../tables.ts). */
  get tables(): DataTables {
    const t = this.t;
    const wrap = <T extends Row>(table: Table<T>): DataTable<T> => ({
      all: async () => table.all(),
      get: async (id) => table.get(id),
      insert: async (row) => table.insert(row),
      update: async (id, patch) => table.update(id, patch),
    });
    return {
      staffUsers: wrap(t.staffUsers),
      portalAccounts: wrap(t.portalAccounts),
      portalTrustedDevices: wrap(t.portalTrustedDevices),
      zones: wrap(t.zones),
      households: wrap(t.households),
      members: wrap(t.members),
      episodes: wrap(t.episodes),
      channels: wrap(t.channels),
      nurses: wrap(t.nurses),
      credentials: wrap(t.credentials),
      credentialDocuments: wrap(t.credentialDocuments),
      agreements: wrap(t.agreements),
      checklistTemplates: wrap(t.checklistTemplates),
      shifts: wrap(t.shifts),
      assignments: wrap(t.assignments),
      clockEvents: wrap(t.clockEvents),
      payouts: wrap(t.payouts),
      tasks: wrap(t.tasks),
      audit: { all: async () => t.audit.all() },
      settings: {
        list: async () => [...t.settings.values()].map(clone),
        upsert: async (row) => {
          t.settings.set(row.key, clone(row));
        },
      },
    };
  }
}

function createMemoryRepositories(s: MemoryStore): Repositories {
  const t = s.t;
  const operationsTable = <T extends Row>(table: Table<T>) => ({
    find: async (where: Partial<T>) =>
      table.where((row) =>
        Object.entries(where).every(([key, value]) => {
          const current = row[key as keyof T];
          return current instanceof Date && value instanceof Date
            ? +current === +value
            : current === value;
        }),
      ),
    insert: async (row: NewRow<T>) => table.insert(row),
    update: async (id: string, patch: Patch<T>) => table.update(id, patch),
  });
  const episodeView = (e: EpisodeRow) => {
    const household = t.households.get(e.householdId);
    const member = t.members.get(e.memberId);
    if (!household || !member) throw new NotFoundError(`episode ${e.id} is incomplete`);
    return { episode: e, household, member };
  };
  const sessions = (table: Table<SessionRow>) => ({
    insert: async (r: NewRow<SessionRow>) => table.insert(r),
    update: async (id: string, p: Patch<SessionRow>) => table.update(id, p),
    findByTokenHash: async (h: string) => table.first((r) => r.tokenHash === h),
    revokeAllForAccount: async (accountId: string, at: Date) => {
      for (const r of table.where((x) => x.accountId === accountId && x.revokedAt === null)) {
        table.update(r.id, { revokedAt: at });
      }
    },
  });

  return {
    staffUsers: {
      insert: async (r) => t.staffUsers.insert(r),
      update: async (id, p) => t.staffUsers.update(id, p),
      get: async (id) => t.staffUsers.get(id),
      findByEmail: async (email) => t.staffUsers.first((r) => lower(r.email) === lower(email)),
      list: async () => t.staffUsers.all(),
    },
    portalAccounts: {
      insert: async (r) => t.portalAccounts.insert(r),
      update: async (id, p) => t.portalAccounts.update(id, p),
      get: async (id) => t.portalAccounts.get(id),
      findByEmail: async (email) => t.portalAccounts.first((r) => lower(r.email) === lower(email)),
      findByGoogleSubject: async (subject) =>
        t.portalAccounts.first((a) => a.googleSubject === subject),
      findByPendingEmail: async (email) =>
        t.portalAccounts.first(
          (r) => r.pendingEmail !== null && lower(r.pendingEmail) === lower(email),
        ),
    },
    staffSessions: sessions(t.staffSessions),
    portalSessions: sessions(t.portalSessions),
    portalTrustedDevices: {
      insert: async (r) => t.portalTrustedDevices.insert(r),
      update: async (id, p) => t.portalTrustedDevices.update(id, p),
      findByTokenHash: async (h) => t.portalTrustedDevices.first((r) => r.tokenHash === h),
      listByAccount: async (accountId) =>
        t.portalTrustedDevices
          .where((r) => r.accountId === accountId)
          .sort(byDate((r) => r.createdAt)),
      revokeAllForAccount: async (accountId, at) => {
        for (const r of t.portalTrustedDevices.where(
          (x) => x.accountId === accountId && x.revokedAt === null,
        )) {
          t.portalTrustedDevices.update(r.id, { revokedAt: at });
        }
      },
    },
    emailVerifications: {
      insert: async (r) => t.emailVerifications.insert(r),
      update: async (id, p) => t.emailVerifications.update(id, p),
      findByTokenHash: async (h) => t.emailVerifications.first((r) => r.tokenHash === h),
      listOpenForAccount: async (id) =>
        t.emailVerifications.where((r) => r.portalAccountId === id && r.usedAt === null),
    },
    management: {
      configChanges: operationsTable(t.configChanges),
      reconciliations: operationsTable(t.reconciliations),
      invoices: operationsTable(t.invoices),
    },
    operations: {
      allocateCode: async (kind, timeZone, at) => {
        const year = yearInTimeZone(at, timeZone);
        const key = kind + '/' + year;
        let next = t.operationsSequence.get(key) ?? 0;
        let code: string;
        do {
          code = formatRecordId(kind, year, ++next);
        } while (
          kind === 'episode'
            ? t.episodes.first((episode) => episode.episodeCode === code)
            : t.opsReferral.first((referral) => referral.referralCode === code)
        );
        t.operationsSequence.set(key, next);
        return code;
      },
      households: operationsTable(t.households),
      members: operationsTable(t.members),
      episodes: operationsTable(t.episodes),
      leads: operationsTable(t.opsLead),
      referrals: operationsTable(t.opsReferral),
      partners: operationsTable(t.partners),
      partnerContacts: operationsTable(t.partnerContacts),
      points: operationsTable(t.points),
      contacts: operationsTable(t.opsFamilyPayerContact),
      hours: operationsTable(t.opsBusinessHoursCalendar),
      holidays: {
        ...operationsTable(t.opsHolidayCalendar),
        remove: async (id) => t.opsHolidayCalendar.delete(id),
      },
      postalCodes: operationsTable(t.opsZipAllowlist),
      bands: operationsTable(t.opsComplexityBandConfig),
      rateTables: operationsTable(t.opsRateTable),
      rateVersions: operationsTable(t.opsRateVersion),
      quotes: operationsTable(t.opsQuote),
      versions: operationsTable(t.opsQuoteVersion),
      agreements: operationsTable(t.opsAgreement),
      sheets: operationsTable(t.opsRateSheet),
      changeOrders: operationsTable(t.opsChangeOrder),
      wallets: operationsTable(t.opsRetainerWallet),
      ledger: operationsTable(t.opsLedgerEntry),
      payments: operationsTable(t.opsPayment),
      caps: operationsTable(t.opsNteCap),
      capRequests: operationsTable(t.capRequests),
    },
    episodes: {
      get: async (id) => {
        const e = t.episodes.get(id);
        return e ? episodeView(e) : null;
      },
      list: async (householdId) =>
        (householdId
          ? t.episodes.where((row) => row.householdId === householdId)
          : t.episodes.all()
        ).map(episodeView),
    },
    channels: {
      getChannelForEpisode: async (episodeId) => t.channels.first((c) => c.episodeId === episodeId),
      createChannel: async (episodeId) => t.channels.insert({ episodeId }),
      listMessages: async (channelId, audience = 'TEAM') =>
        t.messages
          .where((m) => m.channelId === channelId && m.audience === audience)
          .sort(byDate((m) => m.createdAt)),
      insertMessage: async (r) => t.messages.insert(r),
    },
    nurses: {
      insert: async (r) => t.nurses.insert(r),
      update: async (id, p) => t.nurses.update(id, p),
      get: async (id) => t.nurses.get(id),
      findByPortalAccountId: async (id) => t.nurses.first((n) => n.portalAccountId === id),
      list: async () => t.nurses.all().sort((a, b) => a.legalName.localeCompare(b.legalName)),
      listZones: async () => t.zones.all(),
      getZone: async (id) => t.zones.get(id),
    },
    credentials: {
      insert: async (r) => t.credentials.insert(r),
      update: async (id, p) => t.credentials.update(id, p),
      get: async (id) => t.credentials.get(id),
      listByNurse: async (nurseId) => t.credentials.where((c) => c.nurseId === nurseId),
      listWithExpiry: async () => t.credentials.where((c) => c.expiresOn !== null),
      listDocuments: async (credentialId) =>
        t.credentialDocuments
          .where((d) => d.credentialId === credentialId)
          .sort(byDate((d) => d.uploadedAt)),
      insertDocument: async (r) => t.credentialDocuments.insert(r),
      updateDocument: async (id, p) => t.credentialDocuments.update(id, p),
      listAlerts: async (credentialId) =>
        t.credentialAlerts.where((a) => a.credentialId === credentialId),
      insertAlert: async (r) => t.credentialAlerts.insert(r),
    },
    taxForms: {
      insert: async (r) => t.taxForms.insert(r),
      update: async (id, p) => t.taxForms.update(id, p),
      listByNurse: async (nurseId) =>
        t.taxForms.where((d) => d.nurseId === nurseId).sort(byDate((d) => d.uploadedAt)),
    },
    agreements: {
      insert: async (r) => t.agreements.insert(r),
      update: async (id, p) => t.agreements.update(id, p),
      listByNurse: async (nurseId, kind) =>
        t.agreements
          .where((a) => a.nurseId === nurseId && (kind === undefined || a.kind === kind))
          .sort(byDate((a) => a.createdAt)),
      findByEnvelopeId: async (envelopeId) =>
        t.agreements.first((a) => a.envelopeId === envelopeId),
    },
    shifts: {
      insert: async (r) => t.shifts.insert(r),
      update: async (id, p) => t.shifts.update(id, p),
      get: async (id) => t.shifts.first((x) => x.id === id && x.deletedAt === null),
      listByEpisode: async (episodeId) =>
        t.shifts
          .where((x) => x.episodeId === episodeId && x.deletedAt === null)
          .sort(byDate((x) => x.startsAt)),
      listByIds: async (ids) =>
        t.shifts
          .where((x) => ids.includes(x.id) && x.deletedAt === null)
          .sort(byDate((x) => x.startsAt)),
      list: async (filter = {}) =>
        t.shifts
          .where(
            (x) =>
              x.deletedAt === null &&
              (filter.from === undefined || x.endsAt > filter.from) &&
              (filter.to === undefined || x.startsAt < filter.to),
          )
          .sort(byDate((x) => x.startsAt)),
      getChecklistTemplate: async (id) => t.checklistTemplates.get(id),
      getDefaultChecklistTemplate: async () =>
        t.checklistTemplates.all().sort((a, b) => b.version - a.version)[0] ?? null,
    },
    assignments: {
      insert: async (r) => t.assignments.insert(r),
      update: async (id, p) => t.assignments.update(id, p),
      get: async (id) => t.assignments.get(id),
      listByShift: async (shiftId) => t.assignments.where((a) => a.shiftId === shiftId),
      listByShifts: async (ids) => t.assignments.where((a) => ids.includes(a.shiftId)),
      listByNurse: async (nurseId) => t.assignments.where((a) => a.nurseId === nurseId),
    },
    clock: {
      listEvents: async (shiftId) =>
        t.clockEvents.where((e) => e.shiftId === shiftId).sort(byDate((e) => e.at)),
      insertEvent: async (r) => t.clockEvents.insert(r),
      listCompletions: async (shiftId) => t.completions.where((c) => c.shiftId === shiftId),
      insertCompletion: async (r) => t.completions.insert(r),
    },
    geoExceptions: {
      insert: async (r) => t.geoExceptions.insert(r),
      update: async (id, p) => t.geoExceptions.update(id, p),
      get: async (id) => t.geoExceptions.get(id),
      listByShift: async (shiftId) => t.geoExceptions.where((g) => g.shiftId === shiftId),
      list: async (filter = {}) =>
        t.geoExceptions
          .where((g) => filter.status === undefined || g.status === filter.status)
          .sort(byDate((g) => g.createdAt)),
    },
    timesheets: {
      insert: async (r) => t.timesheets.insert(r),
      update: async (id, p) => t.timesheets.update(id, p),
      get: async (id) => t.timesheets.get(id),
      findByShift: async (shiftId) => t.timesheets.first((x) => x.shiftId === shiftId),
      listByNurse: async (nurseId) =>
        t.timesheets.where((x) => x.nurseId === nurseId).sort(byDate((x) => x.createdAt)),
      list: async (filter = {}) =>
        t.timesheets
          .where((x) => filter.status === undefined || filter.status.includes(x.status))
          .sort(byDate((x) => x.createdAt)),
      listApprovals: async (id) =>
        t.approvals.where((a) => a.timesheetId === id).sort(byDate((a) => a.at)),
      insertApproval: async (r) => t.approvals.insert(r),
      updateApproval: async (id, p) => t.approvals.update(id, p),
    },
    payouts: {
      insert: async (r) => t.payouts.insert(r),
      update: async (id, p) => t.payouts.update(id, p),
      get: async (id) => t.payouts.get(id),
      findByNurseAndPeriod: async (nurseId, start) =>
        t.payouts.first(
          (p) => p.nurseId === nurseId && p.periodStart.getTime() === start.getTime(),
        ),
      listByNurse: async (nurseId) =>
        t.payouts
          .where((p) => p.nurseId === nurseId)
          .sort(byDate((p) => p.periodStart))
          .reverse(),
      list: async (filter = {}) =>
        t.payouts
          .where(
            (p) =>
              (filter.periodStart === undefined ||
                p.periodStart.getTime() === filter.periodStart.getTime()) &&
              (filter.status === undefined || filter.status.includes(p.status)),
          )
          .sort(byDate((p) => p.periodStart)),
      listItems: async (payoutId) => t.payoutItems.where((i) => i.payoutId === payoutId),
      replaceItems: async (payoutId, items) => {
        for (const old of t.payoutItems.where((i) => i.payoutId === payoutId)) {
          t.payoutItems.delete(old.id);
        }
        return items.map((i) =>
          t.payoutItems.insert({
            payoutId,
            timesheetId: i.timesheetId,
            amountCents: i.amountCents,
          }),
        );
      },
      findRemittance: async (payoutId) => t.remittances.first((r) => r.payoutId === payoutId),
      insertRemittance: async (r) => t.remittances.insert(r),
    },
    tasks: {
      insert: async (r) => t.tasks.insert(r),
      update: async (id, p) => t.tasks.update(id, p),
      get: async (id) => t.tasks.get(id),
      list: async (filter = {}) =>
        t.tasks
          .where(
            (x) =>
              (filter.status === undefined || filter.status.includes(x.status)) &&
              (filter.ownerId === undefined || x.ownerId === filter.ownerId) &&
              (filter.nurseId === undefined || x.nurseId === filter.nurseId) &&
              (filter.geoExceptionId === undefined || x.geoExceptionId === filter.geoExceptionId),
          )
          .sort(byDate((x) => x.createdAt)),
    },
    audit: {
      append: async (r) => t.audit.insert({ ...r, occurredAt: r.occurredAt ?? s.now() }),
      list: async (filter = {}) => {
        const rows = t.audit
          .where(
            (a) =>
              (filter.entityType === undefined || a.entityType === filter.entityType) &&
              (filter.entityId === undefined || a.entityId === filter.entityId) &&
              (filter.actorStaffId === undefined || a.actorStaffId === filter.actorStaffId) &&
              (filter.actorPortalAccountId === undefined ||
                a.actorPortalAccountId === filter.actorPortalAccountId) &&
              (filter.action === undefined || a.action === filter.action),
          )
          .sort(byDate((a) => a.occurredAt))
          .reverse();
        return filter.limit === undefined ? rows : rows.slice(0, filter.limit);
      },
    },
    settings: {
      list: async () => [...t.settings.values()].map(clone),
      upsert: async (row) => {
        t.settings.set(row.key, clone(row));
      },
    },
    goLiveGate: {
      list: async () => [...t.goLiveGate.values()].map(clone),
    },
    transaction: (fn) => s.transaction(fn),
  };
}
