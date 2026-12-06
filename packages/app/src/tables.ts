/**
 * Raw table access shared by the in-memory store and Postgres: the
 * development seed and the tests' setup and inspection use it, so the same
 * seed and the same tests run against either storage. Application services
 * never use it; they go through the repositories (and their audit entries).
 */
import type {
  AuditLogRow,
  ChecklistTemplateRow,
  ClockEventRow,
  CredentialDocumentRow,
  CredentialRow,
  EpisodeChannelRow,
  EpisodeRow,
  HouseholdRow,
  MemberRow,
  NurseAgreementRow,
  NurseProfileRow,
  PayoutRow,
  PortalAccountRow,
  ShiftAssignmentRow,
  ShiftRow,
  StaffUserRow,
  SystemSettingRow,
  TaskRow,
  TrustedDeviceRow,
  ZoneRow,
} from './records.ts';
import type { NewRow, Patch } from './repositories.ts';

/** Rows in insertion order. */
export interface DataTable<T extends { readonly id: string }> {
  all(): Promise<T[]>;
  get(id: string): Promise<T | null>;
  insert(row: NewRow<T>): Promise<T>;
  update(id: string, patch: Patch<T>): Promise<T>;
}

export interface DataTables {
  readonly staffUsers: DataTable<StaffUserRow>;
  readonly portalAccounts: DataTable<PortalAccountRow>;
  readonly portalTrustedDevices: DataTable<TrustedDeviceRow>;
  readonly zones: DataTable<ZoneRow>;
  readonly households: DataTable<HouseholdRow>;
  readonly members: DataTable<MemberRow>;
  readonly episodes: DataTable<EpisodeRow>;
  readonly channels: DataTable<EpisodeChannelRow>;
  readonly nurses: DataTable<NurseProfileRow>;
  readonly credentials: DataTable<CredentialRow>;
  readonly credentialDocuments: DataTable<CredentialDocumentRow>;
  readonly agreements: DataTable<NurseAgreementRow>;
  readonly checklistTemplates: DataTable<ChecklistTemplateRow>;
  readonly shifts: DataTable<ShiftRow>;
  readonly assignments: DataTable<ShiftAssignmentRow>;
  readonly clockEvents: DataTable<ClockEventRow>;
  readonly payouts: DataTable<PayoutRow>;
  readonly tasks: DataTable<TaskRow>;
  /** Append-only: readable here, written only through the audit repository. */
  readonly audit: { all(): Promise<AuditLogRow[]> };
  readonly settings: {
    list(): Promise<SystemSettingRow[]>;
    upsert(row: SystemSettingRow): Promise<void>;
  };
}
