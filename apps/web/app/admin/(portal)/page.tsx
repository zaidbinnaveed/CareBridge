import { staffNurses } from '@carebridge/app';
import { CREDENTIAL_TYPES, type NurseAvailability } from '@carebridge/domain';
import { Badge, Card, EmptyState, PageHeader, buttonClass } from '@carebridge/ui';
import Link from 'next/link';
import { CREDENTIAL_STATUS, CREDENTIAL_TYPE, NURSE_STAGE, labelOf } from '@/lib/labels';
import {
  CurrencyWarning,
  NoAccess,
  readOrForbidden,
  staffSettings,
} from '@/components/staff/access';
import { formatDateTime } from '@/lib/format';
import { staffPage } from '@/server/page';

const AVAILABILITY: Record<NurseAvailability, string> = {
  AVAILABLE: 'Available now',
  SCHEDULED: 'Scheduled now',
  OUTSIDE_HOURS: 'Outside declared hours',
  HOURS_UNSET: 'Hours not set',
  INELIGIBLE: 'Not assignable',
};

export default async function AdminNursesPage({
  searchParams,
}: {
  searchParams: Promise<{ available?: string }>;
}) {
  const ctx = await staffPage('admin');
  const roster = await readOrForbidden(() => staffNurses.listNurseRoster(ctx));
  const availableOnly = (await searchParams).available === '1';
  const nurses = roster?.nurses.filter((n) => !availableOnly || n.availabilityNow === 'AVAILABLE');
  const { currencyUnset } = await staffSettings(ctx);
  return (
    <>
      <PageHeader title="Nurses" description="Stages, credentials and onboarding decisions." />
      {roster ? (
        <Card className="my-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">Staffing availability</h2>
            <Link
              href={availableOnly ? '/admin' : '/admin?available=1'}
              className={buttonClass('secondary')}
            >
              {availableOnly ? 'Show all nurses' : 'Show available nurses'}
            </Link>
          </div>
          <p className="text-sm text-muted">
            {roster.nurses.filter((n) => n.availabilityNow === 'AVAILABLE').length} available
            &middot; {formatDateTime(roster.asOf, roster.timeZone)} ({roster.timeZone})
          </p>
          <p className="text-sm text-muted">
            Availability combines Bench Approved status, declared weekly hours and scheduled
            assignments.
          </p>
        </Card>
      ) : null}
      <div className="space-y-3">
        {currencyUnset ? <CurrencyWarning /> : null}
        {!nurses ? (
          <NoAccess />
        ) : nurses.length === 0 ? (
          <EmptyState
            title={availableOnly ? 'No nurses showing availability right now' : 'No nurses yet'}
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {nurses.map((n) => {
              const stage = labelOf(NURSE_STAGE, n.stage);
              return (
                <li key={n.id}>
                  <Card className="h-full space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h2 className="text-lg font-semibold">{n.legalName}</h2>
                        <p className="text-sm text-muted">
                          {n.roleTier} &middot; {AVAILABILITY[n.availabilityNow]}
                        </p>
                      </div>
                      <Badge tone={stage.tone}>{stage.label}</Badge>
                    </div>
                    <ul className="flex flex-wrap gap-1" aria-label="Credentials">
                      {CREDENTIAL_TYPES.map((t) => {
                        const s = labelOf(CREDENTIAL_STATUS, n.credentials[t]);
                        return (
                          <li key={t}>
                            <Badge tone={s.tone}>
                              {CREDENTIAL_TYPE[t]}: {s.label}
                            </Badge>
                          </li>
                        );
                      })}
                    </ul>
                    {n.awaitingReview > 0 ? (
                      <p className="text-sm font-semibold text-warning">
                        {n.awaitingReview} awaiting review
                      </p>
                    ) : null}
                    <Link href={`/admin/nurses/${n.id}`} className={buttonClass('secondary')}>
                      Open {n.legalName}
                    </Link>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
