import Link from 'next/link';
import { CareAuthShell } from '@/components/care-front';
import { SignInForm } from '@/components/sign-in-form';
import { googlePortals, portalSchema } from '@/server/google-auth';

export default async function GoogleContinuePage({
  searchParams,
}: {
  searchParams: Promise<{ portal?: string; step?: string }>;
}) {
  const { portal, step } = await searchParams;
  const selected = portalSchema.safeParse(portal);
  const target = selected.success ? selected.data : 'nurse';
  const kind = googlePortals[target];
  return (
    <CareAuthShell portal={target}>
      <h1>Continue with Google</h1>
      {step === 'MFA_ENROL' || step === 'MFA_VERIFY' ? (
        <SignInForm
          kind={kind === 'portal' ? 'nurse' : kind}
          home={'/' + target}
          googleStep={step}
        />
      ) : (
        <p>
          Google sign-in could not be completed. For an existing account, sign in with your
          CareBridge credentials and set up your authenticator first.
        </p>
      )}
      <Link className="underline" href={'/' + target + '/sign-in'}>
        Back to sign-in
      </Link>
    </CareAuthShell>
  );
}
