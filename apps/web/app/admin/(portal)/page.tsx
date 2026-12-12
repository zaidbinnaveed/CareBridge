import { staffNurses } from '@carebridge/app';
import { CREDENTIAL_TYPES, type NurseAvailability } from '@carebridge/domain';
import { Badge, Card, EmptyState, PageHeader, buttonClass } from '@carebridge/ui';
import Link from 'next/link';
import { SearchField } from '@/components/v3/search-field';
import { Button, Field } from '@carebridge/ui';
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
  searchParams: Promise<{ available?: string; q?: string | string[] }>;
}) {
  const ctx = await staffPage('admin');
  const roster = await readOrForbidden(() => staffNurses.listNurseRoster(ctx));
  const { available, q } = await searchParams;
  const availableOnly = available === '1';
  const query = (typeof q === 'string' ? q : '').trim().slice(0, 100);
  const nurses = roster?.nurses.filter(
    (n) =>
      (!availableOnly || n.availabilityNow === 'AVAILABLE') &&
      n.legalName.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const { currencyUnset } = await staffSettings(ctx);
  return (
    <>
      <PageHeader title="Nurses" description="Stages, credentials and onboarding decisions." />
      {roster ? (
        <Card className="my-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">Staffing availability</h2>
            <Link
              href={{
                pathname: '/admin',
                query: {
                  ...(availableOnly ? {} : { available: '1' }),
                  ...(query ? { q: query } : {}),
                },
              }}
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
          <form className="flex flex-wrap items-end gap-2" action="/admin">
            {availableOnly && <input type="hidden" name="available" value="1" />}
            <Field id="nurse-search" label="Search nurses">
              <SearchField
                id="nurse-search"
                name="q"
                defaultValue={query}
                placeholder="Name"
                maxLength={100}
              />
            </Field>
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
        </Card>
      ) : null}
      <div className="space-y-3">
        {currencyUnset ? <CurrencyWarning /> : null}
        {!nurses ? (
          <NoAccess />
        ) : nurses.length === 0 ? (
          <EmptyState
            title={
              query
                ? 'No nurses match this search'
                : availableOnly
                  ? 'No nurses showing availability right now'
                  : 'No nurses yet'
            }
          />
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Nurse roster</caption>
              <thead>
                <tr>
                  <th scope="col">Nurse</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Credentials</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {nurses.map((n) => {
                  const stage = labelOf(NURSE_STAGE, n.stage);
                  return (
                    <tr key={n.id}>
                      <td>
                        <strong>{n.legalName}</strong>
                        <p className="text-muted">
                          {n.roleTier} &middot; {AVAILABILITY[n.availabilityNow]}
                        </p>
                      </td>
                      <td>
                        <Badge tone={stage.tone}>{stage.label}</Badge>
                      </td>
                      <td>
                        <ul className="flex max-w-80 flex-wrap gap-1" aria-label="Credentials">
                          {CREDENTIAL_TYPES.map((t) => {
                            const state = labelOf(CREDENTIAL_STATUS, n.credentials[t]);
                            return (
                              <li key={t}>
                                <Badge tone={state.tone}>
                                  {CREDENTIAL_TYPE[t]}: {state.label}
                                </Badge>
                              </li>
                            );
                          })}
                        </ul>
                        {n.awaitingReview > 0 && (
                          <p className="mt-1 font-semibold text-warning">
                            {n.awaitingReview} awaiting review
                          </p>
                        )}
                      </td>
                      <td>
                        <Link href={`/admin/nurses/${n.id}`} className={buttonClass('secondary')}>
                          Open {n.legalName}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </>
  );
}
