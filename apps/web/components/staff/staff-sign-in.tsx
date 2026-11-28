import { Card } from '@carebridge/ui';
import { redirect } from 'next/navigation';
import { SignInForm } from '@/components/sign-in-form';
import { ThemeToggle } from '@/components/theme-toggle';
import { staffSignedIn } from '@/server/page';

/** Staff sign-in (password + mandatory TOTP), shared by /admin/sign-in and /ops/sign-in. */
export async function StaffSignIn({ portal }: { portal: 'admin' | 'ops' }) {
  if (await staffSignedIn()) redirect(`/${portal}`);
  return (
    <main id="main" className="mx-auto max-w-md px-4 py-10">
      <div className="mb-4 flex justify-end">
        <ThemeToggle />
      </div>
      <Card>
        <h1 className="mb-1 text-2xl font-bold">Staff sign-in</h1>
        <p className="mb-4 text-muted">
          {portal === 'admin' ? 'Admin / Management portal' : 'Operations portal'}
        </p>
        <SignInForm kind="staff" home={`/${portal}`} />
      </Card>
    </main>
  );
}
