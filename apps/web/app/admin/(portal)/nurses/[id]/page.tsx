import { NotFoundError, staffNurses } from '@carebridge/app';
import { Badge, Card, CardTitle, PageHeader, Stat } from '@carebridge/ui';
import { notFound } from 'next/navigation';
import { NoAccess, readOrForbidden, staffSettings } from '@/components/staff/access';
import {
  CredentialReview,
  HourlyRateForm,
  NurseTagsForm,
  StageDecisions,
  TaxFormReview,
} from '@/components/staff/nurse-actions';
import { formatDateTime, formatLocalDate, formatMoney } from '@/lib/format';
import { CREDENTIAL_STATUS, CREDENTIAL_TYPE, NURSE_STAGE, labelOf } from '@/lib/labels';
import { staffPage } from '@/server/page';

export default async function AdminNursePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await staffPage('admin');
  const { id } = await params;
  let nurse;
  try {
    nurse = await readOrForbidden(() => staffNurses.getNurseForStaff(ctx, id));
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  if (nurse === null) return <NoAccess />;
  const { settings } = await staffSettings(ctx);
  const tz = settings.businessTimeZone;
  const stage = labelOf(NURSE_STAGE, nurse.stage);
  const roles = ctx.principal.actor.roles;
  const exec = roles.includes('CLINICAL_EXEC') || roles.includes('OPS_EXEC');

  const zones = exec ? await staffNurses.listSchedulingZones(ctx) : [];
  return (
    <>
      <PageHeader
        title={nurse.legalName}
        description={`${nurse.displayName} · ${nurse.roleTier} · ${nurse.email}${nurse.phone ? ` · ${nurse.phone}` : ''}`}
        actions={<Badge tone={stage.tone}>{stage.label}</Badge>}
      />
      <p className="mb-5 break-all text-sm text-muted">
        Nurse ID <code>{nurse.id}</code>
      </p>
      <div className="space-y-6">
        {nurse.hold ? (
          <Card>
            <CardTitle>Hold</CardTitle>
            <dl className="mt-2 grid gap-3 sm:grid-cols-3">
              <Stat label="Source" value={nurse.hold.source ?? '—'} />
              <Stat label="Reason" value={nurse.hold.reason ?? '—'} />
              <Stat
                label="Since"
                value={nurse.hold.since ? formatDateTime(nurse.hold.since, tz) : '—'}
              />
            </dl>
            {nurse.hold.pendingLift ? (
              <p className="mt-2 text-sm">
                Lift pending ({nurse.hold.pendingLift.reason}); waiting for re-verification of:{' '}
                {nurse.hold.pendingLift.requires.map((t) => CREDENTIAL_TYPE[t] ?? t).join(', ') ||
                  'nothing'}
              </p>
            ) : null}
          </Card>
        ) : null}

        <Card className="space-y-3">
          <CardTitle>Scheduling tags</CardTitle>
          {exec ? (
            <NurseTagsForm
              nurseId={nurse.id}
              zoneId={nurse.zoneId}
              languages={nurse.languages}
              zones={zones}
            />
          ) : (
            <p className="text-sm text-muted">
              {nurse.zone ?? 'Unassigned'} &middot;{' '}
              {nurse.languages.join(', ') || 'No languages recorded'}
            </p>
          )}
        </Card>
        <section aria-labelledby="credentials-heading" className="space-y-3">
          <h2 id="credentials-heading" className="text-xl font-semibold">
            Credentials
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {nurse.credentialDetails.map((c) => {
              const s = labelOf(CREDENTIAL_STATUS, c.status);
              const headingId = `cred-${c.type}`;
              const awaiting = c.documents.some((d) => d.awaitingReview);
              return (
                <Card key={c.type} aria-labelledby={headingId} className="space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 id={headingId} className="text-lg font-semibold">
                      {CREDENTIAL_TYPE[c.type]}
                    </h3>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </div>
                  <dl className="grid grid-cols-2 gap-2">
                    <Stat label="Issued" value={c.issuedOn ? formatLocalDate(c.issuedOn) : '—'} />
                    <Stat
                      label="Expires"
                      value={c.expiresOn ? formatLocalDate(c.expiresOn) : '—'}
                    />
                  </dl>
                  {c.rejectionReason ? (
                    <p className="text-sm text-danger">Rejected: {c.rejectionReason}</p>
                  ) : null}
                  {c.documents.length > 0 ? (
                    <ul className="space-y-1 text-sm">
                      {c.documents.map((d) => (
                        <li key={d.id}>
                          {exec ? (
                            <a
                              className="font-semibold underline"
                              href={`/api/staff/nurses/${nurse.id}/documents/credential/${d.id}`}
                            >
                              {d.filename}
                            </a>
                          ) : (
                            d.filename
                          )}{' '}
                          · {formatLocalDate(d.issuedOn)} to {formatLocalDate(d.expiresOn)}
                          {d.awaitingReview ? (
                            <span className="ml-1 font-semibold text-warning">awaiting review</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted">No documents uploaded.</p>
                  )}
                  {exec ? (
                    <CredentialReview
                      nurseId={nurse.id}
                      type={c.type}
                      canVerify={awaiting || c.status === 'VERIFIED' || c.status === 'EXPIRING'}
                      canReject={awaiting}
                    />
                  ) : null}
                </Card>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="tax-heading">
          <Card className="space-y-2">
            <h2 id="tax-heading" className="text-xl font-semibold">
              Tax forms
            </h2>
            <p>
              Package:{' '}
              <Badge tone={nurse.taxFormsComplete ? 'success' : 'warning'}>
                {nurse.taxFormsComplete ? 'Complete' : 'Incomplete'}
              </Badge>
            </p>
            {nurse.taxForms.length > 0 ? (
              <ul className="space-y-1 text-sm">
                {nurse.taxForms.map((d) => (
                  <li key={d.id}>
                    {exec ? (
                      <a
                        className="font-semibold underline"
                        href={`/api/staff/nurses/${nurse.id}/documents/tax-form/${d.id}`}
                      >
                        {d.filename}
                      </a>
                    ) : (
                      d.filename
                    )}{' '}
                    · {formatDateTime(d.uploadedAt, tz)} ·{' '}
                    {d.status === 'AWAITING_REVIEW'
                      ? 'awaiting review'
                      : d.status === 'VERIFIED'
                        ? 'verified'
                        : 'rejected'}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No tax forms uploaded.</p>
            )}
            {exec && nurse.taxForms.some((d) => d.status === 'AWAITING_REVIEW') ? (
              <TaxFormReview nurseId={nurse.id} />
            ) : null}
          </Card>
        </section>

        <section aria-labelledby="agreements-heading">
          <Card className="space-y-2">
            <h2 id="agreements-heading" className="text-xl font-semibold">
              Agreements
            </h2>
            {nurse.agreements.length === 0 ? (
              <p className="text-sm text-muted">None sent yet.</p>
            ) : (
              <ul className="space-y-1">
                {nurse.agreements.map((a, i) => (
                  <li key={i}>
                    {a.kind === 'CONTRACTOR' ? 'Contractor agreement' : 'Privacy acknowledgement'}:{' '}
                    {a.status.toLowerCase()}
                    {a.signedAt ? `, signed ${formatDateTime(a.signedAt, tz)}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </section>

        <section aria-labelledby="rate-heading">
          <Card className="space-y-2">
            <h2 id="rate-heading" className="text-xl font-semibold">
              Hourly rate
            </h2>
            <p className="text-sm text-muted">
              Current:{' '}
              {nurse.hourlyRateCents === null
                ? 'not set (payouts are skipped until it is)'
                : `${formatMoney(nurse.hourlyRateCents, settings.currency)} per hour`}
            </p>
            {exec ? <HourlyRateForm nurseId={nurse.id} current={nurse.hourlyRateCents} /> : null}
          </Card>
        </section>

        {exec ? (
          <section aria-labelledby="stage-heading">
            <Card className="space-y-2">
              <h2 id="stage-heading" className="text-xl font-semibold">
                Stage decisions
              </h2>
              <StageDecisions nurseId={nurse.id} stage={nurse.stage} />
            </Card>
          </section>
        ) : null}
      </div>
    </>
  );
}
