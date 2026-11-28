import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SignInForm } from '@/components/sign-in-form';
import { ThemeToggle } from '@/components/theme-toggle';
import { nurseSignedIn } from '@/server/page';

export const metadata = { title: 'Sign in | CareBridge Nurse' };

/** Screen 1: sign-in with mandatory MFA (N-1.1). */
export default async function NurseSignInPage() {
  if (await nurseSignedIn()) redirect('/nurse');
  return (
    <main id="main" className="mx-auto max-w-md px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <p className="font-semibold text-primary">CareBridge Nurse</p>
        <ThemeToggle />
      </div>
      <h1 className="mb-4 text-2xl font-bold">Sign in</h1>
      <SignInForm kind="nurse" home="/nurse" />
      <p className="mt-6 text-muted">
        New to CareBridge?{' '}
        <Link href="/nurse/sign-up" className="font-semibold text-primary underline">
          Apply as a nurse
        </Link>
      </p>
    </main>
  );
}
