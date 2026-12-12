import { redirect } from 'next/navigation';
import { CareAuthShell } from '@/components/care-front';
import { GoogleAuthLink } from '@/components/google-auth-link';
import { SignInForm } from '@/components/sign-in-form';
import { partnerSession } from '@/server/page';

export default async function PartnerSignInPage() {
  if (await partnerSession()) redirect('/partner');
  return (
    <CareAuthShell portal="partner">
      <h1>Referral partner sign-in</h1>
      <p className="care-auth-intro">
        Submit and track referrals for your organization. CareBridge sets up your account.
      </p>
      <SignInForm kind="partner" home="/partner" />
      <GoogleAuthLink portal="partner" />
    </CareAuthShell>
  );
}
