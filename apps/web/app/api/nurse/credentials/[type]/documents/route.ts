import { onboarding } from '@carebridge/app';
import { credentialUploadSchema } from '@carebridge/domain/schemas';
import { handle, json, multipart } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-2.2: multipart upload (file + issuedOn + expiresOn); status becomes Submitted. */
export const POST = (
  request: Request,
  ctx: RouteContext<'/api/nurse/credentials/[type]/documents'>,
) =>
  handle(async () => {
    const { type } = await ctx.params;
    const service = await nurseContext(request);
    const { file, fields, bytes } = await multipart(request);
    const meta = credentialUploadSchema.parse({
      type: type.toUpperCase(),
      issuedOn: fields.issuedOn,
      expiresOn: fields.expiresOn,
      mimeType: file.type,
      sizeBytes: file.size,
      filename: file.name,
    });
    return json(await onboarding.uploadCredentialDocument(service, meta, { body: bytes }), 201);
  });
