import { family, operations } from '@carebridge/app';
import { Card, PageHeader } from '@carebridge/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { readOrForbidden } from '@/components/staff/access';
import { VendorFixture } from '@/components/staff/episode-actions';
import { staffPage } from '@/server/page';
import { isProduction } from '@/server/runtime';

export default async function SimulationPage({ params }: { params: Promise<{ id: string }> }) {
  if (isProduction) notFound();
  const { id } = await params;
  const ctx = await staffPage('ops');
  const episode = await readOrForbidden(() => operations.getEpisode(ctx, id));
  if (!episode?.canManage || !episode.managed) notFound();
  const { provisioned } = await family.staffOverview(ctx, id);
  const pending = [
    ...episode.agreements.map((agreement) => ({
      envelopeId: agreement.envelopeId,
      status: agreement.status,
      label: 'Open simulated family agreement',
    })),
    ...episode.changeOrders.map((order) => ({
      envelopeId: order.envelopeId,
      status: order.status,
      label: 'Open simulated change order',
    })),
  ].filter((document) => document.envelopeId && ['SENT', 'VIEWED'].includes(document.status));
  return (
    <>
      <Link className="text-sm underline" href={'/ops/episodes/' + id}>
        Back to episode
      </Link>
      <PageHeader title="Vendor simulator" description={episode.code + ' · Fictional data only'} />
      <Card className="space-y-3">
        {provisioned && pending.length > 0 && (
          <p>The provisioned payer can sign through the Family portal.</p>
        )}
        {!provisioned &&
          pending.map((document) => (
            <Link
              className="btn"
              key={document.envelopeId}
              href={'/dev/fake-esign/' + document.envelopeId}
            >
              {document.label}
            </Link>
          ))}
        <VendorFixture id={id} stage={episode.stage} />
      </Card>
    </>
  );
}
