import { CareAuthShell } from '@/components/care-front';
import { VerifyEmail } from '@/components/nurse/verify-email';

export const metadata = {
  title: 'Confirm email | CareBridge',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

/** Landing page of the email-verification link (sign-up and N-1.3 email change). */
export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <CareAuthShell mode="verify">
      <h1>Confirm your email</h1>
      <VerifyEmail token={token ?? ''} />
    </CareAuthShell>
  );
}
