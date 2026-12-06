import { CareAuthShell } from '@/components/care-front';
import { usesLocalDemoInbox } from '@/server/runtime';
import { SignUpForm } from '@/components/nurse/sign-up-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Apply | CareBridge Nurse' };

export default function NurseSignUpPage() {
  return (
    <CareAuthShell mode="sign-up">
      <h1>Apply as a nurse</h1>
      <p className="care-auth-intro">
        Create your account. After verifying your email, you can submit your four credentials and
        sign your agreements.
      </p>
      <SignUpForm localInbox={usesLocalDemoInbox()} />
    </CareAuthShell>
  );
}
