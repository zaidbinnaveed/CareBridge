import { redirect } from 'next/navigation';
import { CareAuthShell } from '@/components/care-front';
import { GoogleAuthLink } from '@/components/google-auth-link';
import { SignInForm } from '@/components/sign-in-form';
import { familySession } from '@/server/page';

export default async function FamilySignInPage() {
  if (await familySession()) redirect('/family');
  return (
    <CareAuthShell portal="family">
      <h1>Family sign-in</h1>
      <p className="care-auth-intro">
        View your care schedule, agreements and bills. Your care coordinator sets up your account.
      </p>
      <SignInForm kind="family" home="/family" />
      <GoogleAuthLink portal="family" />
    </CareAuthShell>
  );
}
