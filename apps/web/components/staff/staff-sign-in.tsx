import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CareAuthShell } from '@/components/care-front';
import { GoogleAuthLink } from '@/components/google-auth-link';
import { SignInForm } from '@/components/sign-in-form';
import { staffSignedIn } from '@/server/page';

type StaffPortal = 'admin' | 'ops';

export async function StaffSignIn({ portal }: { portal: StaffPortal }) {
  if (await staffSignedIn()) redirect(`/${portal}`);
  return (
    <CareAuthShell portal={portal}>
      <h1>Staff sign-in</h1>
      <p className="care-auth-intro">
        {portal === 'admin'
          ? 'Sign in to review credentials, approvals, and payouts for your role.'
          : 'Sign in to manage assignments, shifts, and exceptions.'}
      </p>
      <SignInForm kind="staff" home={`/${portal}`} />
      <GoogleAuthLink portal={portal} />
    </CareAuthShell>
  );
}

export async function StaffAccess({ portal }: { portal: StaffPortal }) {
  if (await staffSignedIn()) redirect(`/${portal}`);
  return (
    <CareAuthShell portal={portal} mode="sign-up">
      <h1>Get staff access</h1>
      <p className="care-auth-intro">
        Ask your CareBridge administrator to set up your staff account and assign your role.
      </p>
      <ol className="care-access-steps">
        <li>Give your administrator your work email.</li>
        <li>Once your account is ready, sign in and set up your authenticator.</li>
      </ol>
      <Link className="care-header-signin" href={`/${portal}/sign-in`}>
        Go to staff sign-in
      </Link>
    </CareAuthShell>
  );
}
