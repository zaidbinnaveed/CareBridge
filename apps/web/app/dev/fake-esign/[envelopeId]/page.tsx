import { notFound } from 'next/navigation';
import { getApp } from '@/server/runtime';

/** Phase 1 only: the FAKE e-signature vendor's signing screen. */
export default async function FakeSigningPage({
  params,
}: {
  params: Promise<{ envelopeId: string }>;
}) {
  const fakes = (await getApp()).deps.fakes;
  if (!fakes) notFound();
  const { envelopeId } = await params;
  let envelope: ReturnType<typeof fakes.eSignature.describe>;
  try {
    envelope = fakes.eSignature.describe(envelopeId);
  } catch {
    notFound();
  }
  const title =
    envelope.kind === 'CONTRACTOR_AGREEMENT' ? 'Contractor agreement' : 'Privacy acknowledgement';
  return (
    <main className="mx-auto max-w-lg p-4">
      <p className="text-sm font-medium uppercase tracking-wide text-muted">
        Fake e-signature vendor (Phase 1)
      </p>
      <h1 className="mt-2 text-2xl font-semibold">{title}</h1>
      <p className="mt-2">
        Document version {envelope.documentVersion}, for {envelope.signer}. Status:{' '}
        {envelope.status}.
      </p>
      <form method="post" action={`/api/dev/fake-esign/${envelopeId}`} className="mt-6 flex gap-3">
        <button name="decision" value="sign" className="btn btn-primary" type="submit">
          Sign document
        </button>
        <button name="decision" value="decline" className="btn" type="submit">
          Decline
        </button>
      </form>
    </main>
  );
}
