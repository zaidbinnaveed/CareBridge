import { onboarding } from '@carebridge/app';
import { Badge, Card, PageHeader, Progress, type Tone } from '@carebridge/ui';
import Link from 'next/link';
import { WorkflowStep, WorkflowTimeline } from '@/components/v3/operations-components';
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
  const completed = data.steps.filter((step) => step.status === 'DONE').length;
  const next =
    data.steps.find((step) => step.status === 'TODO') ??
    data.steps.find((step) => step.status === 'WAITING');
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
      <Card className="onboarding-overview space-y-4" aria-label="Onboarding progress">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Your checklist</h2>
          <p>
            <strong>
              {completed} of {data.steps.length}
            </strong>{' '}
            complete
          </p>
        </div>
        <Progress label="Completed onboarding steps" value={completed} max={data.steps.length} />
        {next && <p className="text-sm">Next: {STEP[next.key]?.title ?? next.key}</p>}
      </Card>
      <WorkflowTimeline label="Onboarding checklist">
        {data.steps.map((step, i) => {
          const s = STATUS[step.status] ?? { label: step.status, tone: 'neutral' as const };
          const text = STEP[step.key] ?? { title: step.key, body: '' };
          return (
            <WorkflowStep key={step.key} completed={step.status === 'DONE'} marker={i + 1}>
              <Card className="h-full" aria-labelledby={`step-${step.key}`}>
                <div className="flex items-start justify-between gap-2">
                  <h2 id={`step-${step.key}`} className="font-semibold">
                    {text.title}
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
            </WorkflowStep>
          );
        })}
      </WorkflowTimeline>
    </div>
  );
}
