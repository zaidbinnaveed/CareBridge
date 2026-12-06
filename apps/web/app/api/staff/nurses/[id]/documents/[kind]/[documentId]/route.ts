import { NotFoundError, staffNurses } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

const EXTENSION: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

export const GET = (
  request: Request,
  ctx: RouteContext<'/api/staff/nurses/[id]/documents/[kind]/[documentId]'>,
) =>
  handle(async () => {
    const service = await staffContext(request);
    const { id, kind, documentId } = await ctx.params;
    if (kind !== 'credential' && kind !== 'tax-form') throw new NotFoundError('document not found');
    const doc = await staffNurses.downloadNurseDocument(service, id, kind, documentId);
    const extension = EXTENSION[doc.mimeType];
    return new Response(new Uint8Array(doc.body), {
      headers: {
        'content-type': extension ? doc.mimeType : 'application/octet-stream',
        'content-disposition': `attachment; filename="carebridge-document.${extension ?? 'bin'}"`,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  });
