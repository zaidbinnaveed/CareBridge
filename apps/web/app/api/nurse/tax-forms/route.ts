import { onboarding } from '@carebridge/app';
import { taxFormUploadSchema } from '@carebridge/domain/schemas';
import { handle, json, multipart } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-2.5: submit a tax-form document (complete after a staff check). */
export const POST = (request: Request) =>
  handle(async () => {
    const service = await nurseContext(request);
    const { file, bytes } = await multipart(request);
    const meta = taxFormUploadSchema.parse({
      mimeType: file.type,
      sizeBytes: file.size,
      filename: file.name,
    });
    return json(await onboarding.uploadTaxForm(service, meta, { body: bytes }), 201);
  });
