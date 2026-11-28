/**
 * Route-handler plumbing: JSON parsing with the shared Zod schemas, request
 * metadata for the audit log, and one mapping from application errors to
 * HTTP responses. Unexpected errors are logged and answered with a generic
 * 500 (no internals leak to the client).
 */
import { randomUUID } from 'node:crypto';
import { AppError, type RequestMeta } from '@carebridge/app';
import { ZodError, type z } from 'zod';

export function requestMeta(request: Request): RequestMeta {
  const forwarded = request.headers.get('x-forwarded-for');
  return {
    requestId: request.headers.get('x-request-id') ?? randomUUID(),
    ipAddress: forwarded ? (forwarded.split(',')[0]?.trim() ?? null) : null,
    userAgent: request.headers.get('user-agent'),
  };
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  const h = new Headers(headers);
  if (!h.has('cache-control')) h.set('cache-control', 'no-store');
  return Response.json(data, { status, headers: h });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof AppError) {
    const headers: Record<string, string> = {};
    if (error.status === 429 && error.details && typeof error.details === 'object') {
      headers['retry-after'] = String(
        (error.details as { retryAfterSeconds?: number }).retryAfterSeconds ?? 60,
      );
    }
    return json(
      { error: { code: error.code, message: error.message, details: error.details ?? null } },
      error.status,
      headers,
    );
  }
  if (error instanceof ZodError) {
    return json(
      {
        error: {
          code: 'VALIDATION',
          message: 'invalid input',
          details: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      },
      400,
    );
  }
  console.error('[api] unexpected error', error);
  return json({ error: { code: 'INTERNAL', message: 'something went wrong' } }, 500);
}

/** Runs a handler body and turns thrown errors into responses. */
export async function handle(fn: () => Promise<Response | unknown>): Promise<Response> {
  try {
    const result = await fn();
    return result instanceof Response ? result : json(result);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function body<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    raw = undefined;
  }
  return schema.parse(raw);
}

/** Multipart upload: a `file` part plus string fields. */
export async function multipart(request: Request) {
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    throw new ZodError([
      { code: 'custom', path: ['file'], message: 'a file is required', input: null },
    ]);
  }
  const fields: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string') fields[k] = v;
  return { file, fields, bytes: new Uint8Array(await file.arrayBuffer()) };
}
