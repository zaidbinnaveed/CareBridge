'use client';

import { Alert, Button } from '@carebridge/ui';
import { Wordmark } from '@/components/v3/brand';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="mx-auto grid min-h-[60vh] max-w-xl content-center gap-4 p-6">
      <Wordmark />
      <h1 className="cb-page-title">This page couldn’t load</h1>
      <Alert tone="danger">Try loading it again.</Alert>
      <div>
        <Button onClick={reset}>Try again</Button>
      </div>
    </main>
  );
}
