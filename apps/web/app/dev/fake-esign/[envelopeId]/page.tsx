import { notFound } from 'next/navigation';
import { commercialSigningPath, fakeSigner } from '@/server/fake-signing';

/** The local fake e-signature vendor's signing screen. */
export default async function FakeSigningPage({
  params,
}: {
  params: Promise<{ envelopeId: string }>;
}) {
  const { envelopeId } = await params;
  let envelope: ReturnType<Awaited<ReturnType<typeof fakeSigner>>['describe']>;
  try {
    if (envelopeId.startsWith('fake-commercial-')) await commercialSigningPath(envelopeId);
    envelope = (await fakeSigner(envelopeId)).describe(envelopeId);
  } catch {
    notFound();
  }
  const titles = {
    CONTRACTOR_AGREEMENT: 'Contractor agreement',
    PRIVACY_ACKNOWLEDGEMENT: 'Privacy acknowledgement',
    FAMILY_AGREEMENT: 'Family agreement',
    CHANGE_ORDER: 'Change order',
  };
  const title = titles[envelope.kind];
  return (
    <main className="mx-auto max-w-lg p-4">
      <p className="text-sm font-medium uppercase tracking-wide text-muted">
        Fake e-signature vendor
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
