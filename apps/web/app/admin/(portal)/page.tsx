import { staffNurses } from '@carebridge/app';
import { CREDENTIAL_TYPES } from '@carebridge/domain';
import { Badge, Card, EmptyState, PageHeader, buttonClass } from '@carebridge/ui';
import Link from 'next/link';
import { CREDENTIAL_STATUS, CREDENTIAL_TYPE, NURSE_STAGE, labelOf } from '@/lib/labels';
import {
  CurrencyWarning,
  NoAccess,
  readOrForbidden,
  staffSettings,
} from '@/components/staff/access';
import { staffPage } from '@/server/page';

export default async function AdminNursesPage() {
  const ctx = await staffPage('admin');
  const nurses = await readOrForbidden(() => staffNurses.listNurses(ctx));
  const { currencyUnset } = await staffSettings(ctx);
  return (
    <>
      <PageHeader title="Nurses" description="Stages, credentials and onboarding decisions." />
      <div className="space-y-3">
        {currencyUnset ? <CurrencyWarning /> : null}
        {nurses === null ? (
          <NoAccess />
        ) : nurses.length === 0 ? (
          <EmptyState title="No nurses yet" />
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
                        <p className="text-sm text-muted">{n.roleTier}</p>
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
