/**
 * Repository interfaces for every Phase 1 aggregate. Application services
 * depend only on these; Phase 1 runs on the in-memory implementations
 * (src/memory), and Stage 6 adds Prisma implementations in packages/db.
 *
 * Conventions:
 *   - `insert` takes a row without id/timestamps and returns the stored row.
 *   - `update` takes a partial row and returns the updated row; it throws
 *     NotFound when the id does not exist.
 *   - Reads return `null` (single) or `[]` (lists) when nothing matches.
 *   - The audit log is append-only: no update or delete exists.
 *   - Soft delete only (`deletedAt`); there is no hard delete for business rows.
 */
import type { ManagementRepository } from './management-data.ts';
import type { OperationsRepository } from './operations-data.ts';
import type {
  AgreementKind,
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
} from './records.ts';

type Generated = 'id' | 'createdAt' | 'updatedAt';
export type NewRow<T> = Omit<T, Generated & keyof T> & Partial<Pick<T, Generated & keyof T>>;
export type Patch<T> = Partial<Omit<T, 'id' | 'createdAt'>>;

interface Writable<T> {
  insert(row: NewRow<T>): Promise<T>;
  update(id: string, patch: Patch<T>): Promise<T>;
}

// --- Identity and sessions ----------------------------------------------------------

export interface StaffUserRepository extends Writable<StaffUserRow> {
  get(id: string): Promise<StaffUserRow | null>;
  findByEmail(email: string): Promise<StaffUserRow | null>;
  list(): Promise<StaffUserRow[]>;
}

export interface PortalAccountRepository extends Writable<PortalAccountRow> {
  get(id: string): Promise<PortalAccountRow | null>;
  findByEmail(email: string): Promise<PortalAccountRow | null>;
  findByGoogleSubject(subject: string): Promise<PortalAccountRow | null>;
  findByPendingEmail(email: string): Promise<PortalAccountRow | null>;
}

export interface SessionRepository extends Writable<SessionRow> {
  findByTokenHash(tokenHash: string): Promise<SessionRow | null>;
  revokeAllForAccount(accountId: string, at: Date): Promise<void>;
}

export interface TrustedDeviceRepository extends Writable<TrustedDeviceRow> {
  findByTokenHash(tokenHash: string): Promise<TrustedDeviceRow | null>;
  listByAccount(accountId: string): Promise<TrustedDeviceRow[]>;
  revokeAllForAccount(accountId: string, at: Date): Promise<void>;
}

export interface EmailVerificationRepository extends Writable<EmailVerificationRow> {
  findByTokenHash(tokenHash: string): Promise<EmailVerificationRow | null>;
  listOpenForAccount(portalAccountId: string): Promise<EmailVerificationRow[]>;
}

// --- Episodes (read only in Phase 1) -------------------------------------------------

export interface EpisodeView {
  readonly episode: EpisodeRow;
  readonly household: HouseholdRow;
  readonly member: MemberRow;
}

export interface EpisodeRepository {
  get(id: string): Promise<EpisodeView | null>;
  list(householdId?: string): Promise<EpisodeView[]>;
}

export interface ChannelRepository {
  getChannelForEpisode(episodeId: string): Promise<EpisodeChannelRow | null>;
  createChannel(episodeId: string): Promise<EpisodeChannelRow>;
  listMessages(
    channelId: string,
    audience?: ChannelMessageRow['audience'],
  ): Promise<ChannelMessageRow[]>;
  insertMessage(row: NewRow<ChannelMessageRow>): Promise<ChannelMessageRow>;
}

// --- Workforce -----------------------------------------------------------------------------

export interface NurseRepository extends Writable<NurseProfileRow> {
  get(id: string): Promise<NurseProfileRow | null>;
  findByPortalAccountId(portalAccountId: string): Promise<NurseProfileRow | null>;
  list(): Promise<NurseProfileRow[]>;
  listZones(): Promise<ZoneRow[]>;
  getZone(id: string): Promise<ZoneRow | null>;
}

export interface CredentialRepository extends Writable<CredentialRow> {
  get(id: string): Promise<CredentialRow | null>;
  listByNurse(nurseId: string): Promise<CredentialRow[]>;
  /** Every credential that has an expiry date (nightly job). */
  listWithExpiry(): Promise<CredentialRow[]>;
  listDocuments(credentialId: string): Promise<CredentialDocumentRow[]>;
  insertDocument(row: NewRow<CredentialDocumentRow>): Promise<CredentialDocumentRow>;
  updateDocument(id: string, patch: Patch<CredentialDocumentRow>): Promise<CredentialDocumentRow>;
  listAlerts(credentialId: string): Promise<CredentialAlertRow[]>;
  insertAlert(row: NewRow<CredentialAlertRow>): Promise<CredentialAlertRow>;
}

export interface TaxFormRepository extends Writable<TaxFormDocumentRow> {
  listByNurse(nurseId: string): Promise<TaxFormDocumentRow[]>;
}

/** ContractorAgreement and PrivacyAcknowledgement. */
export interface AgreementRepository extends Writable<NurseAgreementRow> {
  listByNurse(nurseId: string, kind?: AgreementKind): Promise<NurseAgreementRow[]>;
  findByEnvelopeId(envelopeId: string): Promise<NurseAgreementRow | null>;
}

// --- Scheduling ----------------------------------------------------------------------------

export interface ShiftRepository extends Writable<ShiftRow> {
  get(id: string): Promise<ShiftRow | null>;
  listByEpisode(episodeId: string): Promise<ShiftRow[]>;
  listByIds(ids: readonly string[]): Promise<ShiftRow[]>;
  list(filter?: { readonly from?: Date; readonly to?: Date }): Promise<ShiftRow[]>;
  getChecklistTemplate(id: string): Promise<ChecklistTemplateRow | null>;
  getDefaultChecklistTemplate(): Promise<ChecklistTemplateRow | null>;
}

export interface AssignmentRepository extends Writable<ShiftAssignmentRow> {
  get(id: string): Promise<ShiftAssignmentRow | null>;
  listByShift(shiftId: string): Promise<ShiftAssignmentRow[]>;
  listByShifts(shiftIds: readonly string[]): Promise<ShiftAssignmentRow[]>;
  listByNurse(nurseId: string): Promise<ShiftAssignmentRow[]>;
}

export interface ClockRepository {
  listEvents(shiftId: string): Promise<ClockEventRow[]>;
  insertEvent(row: NewRow<ClockEventRow>): Promise<ClockEventRow>;
  listCompletions(shiftId: string): Promise<ChecklistCompletionRow[]>;
  insertCompletion(row: NewRow<ChecklistCompletionRow>): Promise<ChecklistCompletionRow>;
}

export interface GeoExceptionRepository extends Writable<GeoExceptionRow> {
  get(id: string): Promise<GeoExceptionRow | null>;
  listByShift(shiftId: string): Promise<GeoExceptionRow[]>;
  list(filter?: { readonly status?: GeoExceptionRow['status'] }): Promise<GeoExceptionRow[]>;
}

// --- Timesheets and money out ----------------------------------------------------------

export interface TimesheetRepository extends Writable<TimesheetRow> {
  get(id: string): Promise<TimesheetRow | null>;
  findByShift(shiftId: string): Promise<TimesheetRow | null>;
  listByNurse(nurseId: string): Promise<TimesheetRow[]>;
  list(filter?: { readonly status?: readonly TimesheetRow['status'][] }): Promise<TimesheetRow[]>;
  listApprovals(timesheetId: string): Promise<TimesheetApprovalRow[]>;
  insertApproval(row: NewRow<TimesheetApprovalRow>): Promise<TimesheetApprovalRow>;
  updateApproval(id: string, patch: Patch<TimesheetApprovalRow>): Promise<TimesheetApprovalRow>;
}

export interface PayoutRepository extends Writable<PayoutRow> {
  get(id: string): Promise<PayoutRow | null>;
  findByNurseAndPeriod(nurseId: string, periodStart: Date): Promise<PayoutRow | null>;
  listByNurse(nurseId: string): Promise<PayoutRow[]>;
  list(filter?: {
    readonly periodStart?: Date;
    readonly status?: readonly PayoutRow['status'][];
  }): Promise<PayoutRow[]>;
  listItems(payoutId: string): Promise<PayoutItemRow[]>;
  /** Replaces the items of an unpaid payout (amounts are recomputed each run). */
  replaceItems(
    payoutId: string,
    items: readonly { readonly timesheetId: string; readonly amountCents: number }[],
  ): Promise<PayoutItemRow[]>;
  findRemittance(payoutId: string): Promise<RemittanceRow | null>;
  insertRemittance(row: NewRow<RemittanceRow>): Promise<RemittanceRow>;
}

// --- Ops, audit, config ------------------------------------------------------------------------

export interface TaskRepository extends Writable<TaskRow> {
  get(id: string): Promise<TaskRow | null>;
  list(filter?: {
    readonly status?: readonly TaskRow['status'][];
    readonly ownerId?: string;
    readonly geoExceptionId?: string;
    readonly nurseId?: string;
  }): Promise<TaskRow[]>;
}

export interface AuditLogRepository {
  /** Append-only: the only write. */
  append(row: NewRow<AuditLogRow>): Promise<AuditLogRow>;
  list(filter?: {
    readonly entityType?: string;
    readonly entityId?: string;
    readonly actorStaffId?: string;
    readonly actorPortalAccountId?: string;
    readonly action?: string;
    readonly limit?: number;
  }): Promise<AuditLogRow[]>;
}

export interface SettingsRepository {
  list(): Promise<SystemSettingRow[]>;
  upsert(row: SystemSettingRow): Promise<void>;
}

export interface GoLiveGateRepository {
  list(): Promise<GoLiveGateRow[]>;
}

/** Everything a service needs, plus a transaction boundary. */
export interface Repositories {
  readonly staffUsers: StaffUserRepository;
  readonly portalAccounts: PortalAccountRepository;
  readonly staffSessions: SessionRepository;
  readonly portalSessions: SessionRepository;
  readonly portalTrustedDevices: TrustedDeviceRepository;
  readonly emailVerifications: EmailVerificationRepository;
  readonly episodes: EpisodeRepository;
  readonly operations: OperationsRepository;
  readonly management: ManagementRepository;
  readonly channels: ChannelRepository;
  readonly nurses: NurseRepository;
  readonly credentials: CredentialRepository;
  readonly taxForms: TaxFormRepository;
  readonly agreements: AgreementRepository;
  readonly shifts: ShiftRepository;
  readonly assignments: AssignmentRepository;
  readonly clock: ClockRepository;
  readonly geoExceptions: GeoExceptionRepository;
  readonly timesheets: TimesheetRepository;
  readonly payouts: PayoutRepository;
  readonly tasks: TaskRepository;
  readonly audit: AuditLogRepository;
  readonly settings: SettingsRepository;
  readonly goLiveGate: GoLiveGateRepository;
  /**
   * Runs `fn` atomically: if it throws, every write inside it is rolled back.
   * Nested calls join the outer transaction.
   */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
}
