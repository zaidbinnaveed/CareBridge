import { redirect } from 'next/navigation';
import { CareAuthShell } from '@/components/care-front';
import { GoogleAuthLink } from '@/components/google-auth-link';
import { SignInForm } from '@/components/sign-in-form';
import { nurseSignedIn } from '@/server/page';

export const metadata = { title: 'Sign in | CareBridge Nurse' };

export default async function NurseSignInPage() {
  if (await nurseSignedIn()) redirect('/nurse');
  return (
    <CareAuthShell>
      <h1>Sign in</h1>
      <p className="care-auth-intro">Check your shifts, credentials and pay.</p>
      <SignInForm kind="nurse" home="/nurse" />
      <GoogleAuthLink portal="nurse" />
    </CareAuthShell>
  );
}
