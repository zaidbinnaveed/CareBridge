import { SignUpForm } from '@/components/nurse/sign-up-form';

export const metadata = { title: 'Apply | CareBridge Nurse' };

/** Acceptance criterion 1: a new applicant signs up. */
export default function NurseSignUpPage() {
  return (
    <main id="main" className="mx-auto max-w-md px-4 py-8">
      <p className="mb-6 font-semibold text-primary">CareBridge Nurse</p>
      <h1 className="mb-2 text-2xl font-bold">Apply as a nurse</h1>
      <p className="mb-4 text-muted">
        Create your account. Next you will upload your four credentials and sign your agreements.
      </p>
      <SignUpForm />
    </main>
  );
}
