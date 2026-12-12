import { onboarding } from '@carebridge/app';
import { Alert, Badge, Card, PageHeader } from '@carebridge/ui';
import { CredentialUploadForm } from '@/components/nurse/credential-upload-form';
import { TaxFormUpload } from '@/components/nurse/tax-form-upload';
import { formatLocalDate } from '@/lib/format';
import { CREDENTIAL_STATUS, CREDENTIAL_TYPE, labelOf } from '@/lib/labels';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Credentials | CareBridge Nurse' };

/** Screen 8: credential checklist, uploads, expiry dates (N-2.1, N-2.2, N-2.4, N-2.5). */
export default async function CredentialsPage() {
  const ctx = await nursePage();
  const [credentials, me, alerts] = await Promise.all([
    onboarding.listMyCredentials(ctx),
    onboarding.getMe(ctx),
    onboarding.getAlerts(ctx),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Credentials and documents"
        description="PDF, JPG or PNG, up to 10 MB each. Staff verify every document."
      />
      {me.hold?.stage === 'BENCH_HOLD' ? (
        <Alert tone="warning" title="Full re-credentialing">
          While you are on Bench Hold after an expiry, all four credentials must be verified again,
          not just the one that expired.
        </Alert>
      ) : null}
      <div className="credential-grid">
        {credentials.map((c) => {
          const s = labelOf(CREDENTIAL_STATUS, c.status);
          const name = CREDENTIAL_TYPE[c.type] ?? c.type;
          return (
            <Card key={c.type} className="credential-card" aria-labelledby={`cred-${c.type}`}>
              <div className="flex items-start justify-between gap-2">
                <h2 id={`cred-${c.type}`} className="text-lg font-semibold">
                  {name}
                </h2>
                <Badge tone={s.tone}>{s.label}</Badge>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <div>
                  <dt className="text-muted">Issued</dt>
                  <dd>{c.issuedOn ? formatLocalDate(c.issuedOn) : '-'}</dd>
                </div>
                <div>
                  <dt className="text-muted">Expires</dt>
                  <dd>{c.expiresOn ? formatLocalDate(c.expiresOn) : '-'}</dd>
                </div>
              </dl>
              {c.renewalPending ? (
                <p className="mt-2 text-sm font-medium text-warning">
                  Renewal uploaded, waiting for staff.
                </p>
              ) : null}
              {c.rejectionReason ? (
                <p className="mt-2 text-sm font-medium text-danger">
                  Rejected: {c.rejectionReason}
                </p>
              ) : null}
              {c.documents.length > 0 ? (
                <ul className="mt-2 text-sm text-muted">
                  {c.documents.map((d) => (
                    <li key={d.id}>
                      {d.filename} · {Math.ceil(d.sizeBytes / 1024)} KB
                    </li>
                  ))}
                </ul>
              ) : null}
              {alerts
                .filter(
                  (alert) =>
                    alert.kind === 'CREDENTIAL_EXPIRING' && alert.credentialType === c.type,
                )
                .map(
                  (alert) =>
                    alert.kind === 'CREDENTIAL_EXPIRING' && (
                      <p key={alert.threshold} className="mt-2 text-sm text-warning">
                        {alert.threshold}-day expiry reminder
                      </p>
                    ),
                )}
              <details className="credential-details mt-3">
                <summary className="min-h-11 cursor-pointer py-2 font-semibold text-primary">
                  Upload {c.status === 'MISSING' ? 'document' : 'a new document'}
                </summary>
                <CredentialUploadForm type={c.type} label={name} />
              </details>
            </Card>
          );
        })}
      </div>
      <Card id="tax-forms" aria-labelledby="tax-heading">
        <div className="flex items-start justify-between gap-2">
          <h2 id="tax-heading" className="text-lg font-semibold">
            Tax forms
          </h2>
          <Badge tone={me.taxFormsComplete ? 'success' : 'warning'}>
            {me.taxFormsComplete ? 'Complete' : 'Not complete'}
          </Badge>
        </div>
        <p className="mt-1 text-muted">
          Your tax-form package must be complete before your first payment; until then payments are
          held.
        </p>
        <TaxFormUpload />
      </Card>
    </div>
  );
}
