'use client';
import { credentialUploadSchema } from '@carebridge/domain/schemas';
import { Alert, Button, Field, Input } from '@carebridge/ui';
import { useRouter } from 'next/navigation';
import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { DocumentPanel } from '@/components/v3/operations-components';
import { api } from '@/lib/api';

/** N-2.2: one document with its issue and expiry dates; checked with the shared schema first. */
export function CredentialUploadForm({ type, label }: { type: string; label: string }) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [filename, setFilename] = useState('');
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const id = (k: string) => `${type}-${k}`;

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (busy || !picker.current) return;
    if (event.dataTransfer.files.length !== 1) {
      setErrors({ file: 'Choose one file at a time' });
      return;
    }
    picker.current.files = event.dataTransfer.files;
    setFilename(event.dataTransfer.files[0]?.name ?? '');
    setErrors({});
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const file = data.get('file');
    const parsed = credentialUploadSchema.safeParse({
      type,
      issuedOn: data.get('issuedOn'),
      expiresOn: data.get('expiresOn'),
      mimeType: file instanceof File ? file.type : '',
      sizeBytes: file instanceof File ? file.size : 0,
      filename: file instanceof File ? file.name : '',
    });
    if (!(file instanceof File) || file.size === 0) {
      setErrors({ file: 'Choose a file' });
      return;
    }
    if (!parsed.success) {
      const map: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0]);
        map[key === 'mimeType' || key === 'sizeBytes' || key === 'filename' ? 'file' : key] =
          key === 'mimeType' ? 'Use a PDF, JPG or PNG file' : issue.message;
      }
      setErrors(map);
      return;
    }
    setErrors({});
    setBusy(true);
    const body = new FormData();
    body.set('file', file);
    body.set('issuedOn', parsed.data.issuedOn);
    body.set('expiresOn', parsed.data.expiresOn);
    const r = await api(`/api/nurse/credentials/${type.toLowerCase()}/documents`, {
      form: body,
      method: 'POST',
    });
    setBusy(false);
    if (!r.ok) return setStatus({ tone: 'danger', text: r.error.message });
    form.reset();
    setFilename('');
    setStatus({ tone: 'success', text: `${label} uploaded. Staff will verify it.` });
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="mt-2 space-y-3" noValidate aria-label={`Upload ${label}`}>
      {status ? <Alert tone={status.tone}>{status.text}</Alert> : null}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={drop}
      >
        <DocumentPanel dragging={dragging} busy={busy}>
          <Field
            id={id('file')}
            label="File"
            hint={filename || 'Choose or drop one PDF, JPG or PNG, up to 10 MB.'}
            error={errors.file ?? null}
          >
            <Input
              id={id('file')}
              name="file"
              ref={picker}
              type="file"
              hasHint
              onChange={(event) => {
                setFilename(event.currentTarget.files?.[0]?.name ?? '');
                setErrors({});
              }}
              disabled={busy}
              accept="application/pdf,image/jpeg,image/png"
              hasError={!!errors.file}
            />
          </Field>
        </DocumentPanel>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field id={id('issuedOn')} label="Issue date" error={errors.issuedOn ?? null}>
          <Input id={id('issuedOn')} name="issuedOn" type="date" hasError={!!errors.issuedOn} />
        </Field>
        <Field id={id('expiresOn')} label="Expiry date" error={errors.expiresOn ?? null}>
          <Input id={id('expiresOn')} name="expiresOn" type="date" hasError={!!errors.expiresOn} />
        </Field>
      </div>
      <Button type="submit" busy={busy}>
        Upload {label}
      </Button>
    </form>
  );
}
