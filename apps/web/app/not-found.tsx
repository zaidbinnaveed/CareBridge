import { PrimaryLink, Wordmark } from '@/components/v3/brand';

export default function NotFound() {
  return (
    <main id="main" className="mx-auto grid min-h-dvh max-w-3xl content-center gap-4 p-6">
      <Wordmark />
      <h1 className="cb-page-title">Page not found</h1>
      <p className="text-muted">Check the address or return to the CareBridge homepage.</p>
      <div>
        <PrimaryLink href="/">Return to CareBridge</PrimaryLink>
      </div>
    </main>
  );
}
