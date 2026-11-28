import { onboarding } from '@carebridge/app';
import { Badge, Card, PageHeader, type Tone } from '@carebridge/ui';
import Link from 'next/link';
import { SignAgreementButton } from '@/components/nurse/sign-agreement-button';
import { CREDENTIAL_STATUS, CREDENTIAL_TYPE, NURSE_STAGE, labelOf } from '@/lib/labels';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Onboarding | CareBridge Nurse' };

const STEP: Record<string, { title: string; body: string }> = {
  documents: {
    title: 'Upload your four credentials',
    body: 'Licence, CPR, TB test and background check (PDF, JPG or PNG, up to 10 MB each).',
  },
  verification: { title: 'Staff verify your credentials', body: 'We check each document.' },
  privacy: {
    title: 'Sign the privacy acknowledgement',
    body: 'Required before you join the bench.',
  },
  contractor: {
    title: 'Sign the contractor agreement',
    body: 'Available once your credentials are verified (stage Contract Sent).',
  },
  taxForms: {
    title: 'Submit your tax forms',
    body: 'Needed before your first payment; we check them for you.',
  },
};

const STATUS: Record<string, { label: string; tone: Tone }> = {
  DONE: { label: 'Done', tone: 'success' },
  TODO: { label: 'To do', tone: 'info' },
  WAITING: { label: 'Waiting for staff', tone: 'warning' },
  LOCKED: { label: 'Not yet', tone: 'neutral' },
};

/** Screen 2: stage, outstanding steps, sign buttons (N-1.5, N-1.6). */
export default async function OnboardingPage() {
  const ctx = await nursePage();
  const data = await onboarding.getOnboarding(ctx);
  const stage = labelOf(NURSE_STAGE, data.stage);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Onboarding"
        description={
          data.assignable
            ? 'You are on the bench: you can be assigned to shifts.'
            : 'Complete these steps to join the bench.'
        }
        actions={<Badge tone={stage.tone}>Stage: {stage.label}</Badge>}
      />
      <ol className="space-y-3">
        {data.steps.map((step, i) => {
          const s = STATUS[step.status] ?? { label: step.status, tone: 'neutral' as const };
          const text = STEP[step.key] ?? { title: step.key, body: '' };
          return (
            <li key={step.key}>
              <Card aria-labelledby={`step-${step.key}`}>
                <div className="flex items-start justify-between gap-2">
                  <h2 id={`step-${step.key}`} className="font-semibold">
                    {i + 1}. {text.title}
                  </h2>
                  <Badge tone={s.tone}>{s.label}</Badge>
                </div>
                <p className="mt-1 text-muted">{text.body}</p>
                {step.key === 'documents' ? (
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {data.credentials.map((c) => {
                      const cs = labelOf(CREDENTIAL_STATUS, c.status);
                      return (
                        <li key={c.type}>
                          <Badge tone={cs.tone}>
                            {CREDENTIAL_TYPE[c.type]}: {cs.label}
                          </Badge>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {step.key === 'documents' && step.status !== 'DONE' ? (
                  <Link
                    href="/nurse/credentials"
                    className="mt-3 inline-block font-semibold text-primary underline"
                  >
                    Upload documents
                  </Link>
                ) : null}
                {(step.key === 'privacy' || step.key === 'contractor') && step.canSign ? (
                  <div className="mt-3">
                    <SignAgreementButton kind={step.key === 'privacy' ? 'privacy' : 'contractor'} />
                  </div>
                ) : null}
                {step.key === 'taxForms' && step.status === 'TODO' ? (
                  <Link
                    href="/nurse/credentials#tax-forms"
                    className="mt-3 inline-block font-semibold text-primary underline"
                  >
                    Submit tax forms
                  </Link>
                ) : null}
              </Card>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
