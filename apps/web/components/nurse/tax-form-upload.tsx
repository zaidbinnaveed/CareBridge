'use client';
import { taxFormUploadSchema } from '@carebridge/domain/schemas';
import { Alert, Button, Field, Input } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { DocumentPanel } from '@/components/v3/operations-components';
import { api } from '@/lib/api';

/** N-2.5: submit the tax-form package (one file at a time). */
export function TaxFormUpload() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const file = new FormData(form).get('file');
    if (!(file instanceof File) || file.size === 0) {
      return setStatus({ tone: 'danger', text: 'Choose a file' });
    }
    const parsed = taxFormUploadSchema.safeParse({
      mimeType: file.type,
      sizeBytes: file.size,
      filename: file.name,
    });
    if (!parsed.success)
      return setStatus({ tone: 'danger', text: 'Use a PDF, JPG or PNG file up to 10 MB' });
    setBusy(true);
    const body = new FormData();
    body.set('file', file);
    const r = await api('/api/nurse/tax-forms', { form: body, method: 'POST' });
    setBusy(false);
    if (!r.ok) return setStatus({ tone: 'danger', text: r.error.message });
    form.reset();
    setStatus({ tone: 'success', text: 'Tax form submitted. Staff will check it.' });
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3" noValidate aria-label="Submit tax forms">
      {status ? <Alert tone={status.tone}>{status.text}</Alert> : null}
      <DocumentPanel dragging={false} busy={busy}>
        <Field id="tax-file" label="Tax form file" hint="PDF, JPG or PNG, up to 10 MB.">
          <Input
            id="tax-file"
            name="file"
            type="file"
            hasHint
            disabled={busy}
            accept="application/pdf,image/jpeg,image/png"
          />
        </Field>
      </DocumentPanel>
      <Button type="submit" busy={busy}>
        Submit tax form
      </Button>
    </form>
  );
}
