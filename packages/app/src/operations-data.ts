import type { IdKind } from '@carebridge/domain';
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
import type { EpisodeRow, HouseholdRow, MemberRow } from './records.ts';
import type { NewRow, Patch } from './repositories.ts';

export interface OperationsTable<T> {
  find(where: Partial<T>): Promise<T[]>;
  insert(input: NewRow<T>): Promise<T>;
  update(id: string, input: Patch<T>): Promise<T>;
}

type AppendOnly<T> = Pick<OperationsTable<T>, 'find' | 'insert'>;

export interface OperationsRepository {
  allocateCode(kind: IdKind, timeZone: string, at: Date): Promise<string>;
  leads: OperationsTable<Lead>;
  referrals: OperationsTable<Referral>;
  partners: OperationsTable<ReferralPartner>;
  partnerContacts: OperationsTable<PartnerContact>;
  points: AppendOnly<PointsLedger>;
  households: AppendOnly<HouseholdRow>;
  members: AppendOnly<MemberRow>;
  episodes: OperationsTable<EpisodeRow>;
  contacts: OperationsTable<FamilyPayerContact>;
  hours: OperationsTable<BusinessHoursCalendar>;
  holidays: OperationsTable<HolidayCalendar> & { remove(id: string): Promise<void> };
  postalCodes: OperationsTable<ZipAllowlist>;
  bands: OperationsTable<ComplexityBandConfig>;
  rateTables: AppendOnly<RateTable>;
  rateVersions: AppendOnly<RateVersion>;
  quotes: OperationsTable<Quote>;
  versions: OperationsTable<QuoteVersion>;
  agreements: OperationsTable<Agreement>;
  sheets: OperationsTable<RateSheet>;
  changeOrders: OperationsTable<ChangeOrder>;
  wallets: OperationsTable<RetainerWallet>;
  ledger: AppendOnly<LedgerEntry>;
  payments: AppendOnly<Payment>;
  caps: OperationsTable<NteCap>;
  capRequests: OperationsTable<NteIncreaseRequest>;
}

export async function activePartnerMembership(data: OperationsRepository, portalAccountId: string) {
  const [contact] = await data.partnerContacts.find({ portalAccountId, deletedAt: null });
  if (!contact) return null;
  const [partner] = await data.partners.find({
    id: contact.partnerId,
    active: true,
    deletedAt: null,
  });
  return partner ? { partner, contact } : null;
}

export const operationsSeedRates = {
  hourly: { RN: 180_000, LPN: 135_000, CNA: 95_000 },
  meteredUnitCents: 50_000,
};

export const operationsCalendarSeed = (timeZone: string) =>
  Array.from({ length: 7 }, (_, index) => ({
    dayOfWeek: index + 1,
    isOpen: index < 5,
    opensAtMin: index < 5 ? 9 * 60 : null,
    closesAtMin: index < 5 ? 17 * 60 : null,
    timeZone,
  }));

export const operationsBandsSeed = [
  { band: 'GREEN', label: 'Green', description: 'Standard coordination', sortOrder: 1 },
  { band: 'YELLOW', label: 'Yellow', description: 'Additional coordination', sortOrder: 2 },
  { band: 'RED', label: 'Red', description: 'Enhanced coordination', sortOrder: 3 },
] as const;
