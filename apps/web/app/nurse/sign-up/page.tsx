import { cookies } from 'next/headers';
import { GoogleAuthLink } from '@/components/google-auth-link';
import {
  GOOGLE_SIGNUP,
  googleConfig,
  identitySchema,
  readGoogleCookie,
} from '@/server/google-auth';
import { CareAuthShell } from '@/components/care-front';
import { usesLocalDemoInbox } from '@/server/runtime';
import { SignUpForm } from '@/components/nurse/sign-up-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Apply | CareBridge Nurse' };

export default async function NurseSignUpPage() {
  const config = googleConfig();
  const identity =
    config &&
    readGoogleCookie(
      config.clientSecret,
      GOOGLE_SIGNUP,
      (await cookies()).get(GOOGLE_SIGNUP)?.value ?? null,
      identitySchema,
    );
  return (
    <CareAuthShell mode="sign-up">
      <h1>Apply as a nurse</h1>
      <p className="care-auth-intro">
        {identity
          ? 'Complete your application with your verified Google email.'
          : 'Create your account. After verifying your email, you can submit your four credentials and sign your agreements.'}
      </p>
      <SignUpForm localInbox={usesLocalDemoInbox()} googleEmail={identity?.email} />
      {!identity && <GoogleAuthLink portal="nurse" signup />}
    </CareAuthShell>
  );
}
