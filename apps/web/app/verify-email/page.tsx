import { VerifyEmail } from '@/components/nurse/verify-email';

export const metadata = { title: 'Confirm email | CareBridge' };

/** Landing page of the email-verification link (sign-up and N-1.3 email change). */
export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <main id="main" className="mx-auto max-w-md px-4 py-8">
      <h1 className="mb-4 text-2xl font-bold">Confirm your email</h1>
      <VerifyEmail token={token ?? ''} />
    </main>
  );
}
