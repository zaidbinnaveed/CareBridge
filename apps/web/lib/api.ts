'use client';
/**
 * Browser-side calls to our own API. Every screen mutates through the same
 * /api endpoints the tests exercise; reads are done server-side by the pages.
 */

export interface ApiError {
  readonly code: string;
  readonly message: string;
  readonly details: unknown;
}

export type ApiResult<T> =
  | { readonly ok: true; readonly status: number; readonly data: T }
  | { readonly ok: false; readonly status: number; readonly error: ApiError; readonly data?: T };

export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown; form?: FormData } = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;
  if (init.form) body = init.form;
  else if (init.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(init.body);
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (body ? 'POST' : 'GET'),
      headers,
      ...(body !== undefined ? { body } : {}),
      credentials: 'same-origin',
    });
  } catch {
    return {
      ok: false,
      status: 0,
      error: {
        code: 'NETWORK',
        message: 'No connection. Check your signal and try again.',
        details: null,
      },
    };
  }
  const json = (await res.json().catch(() => null)) as unknown;
  if (res.ok) return { ok: true, status: res.status, data: json as T };
  const err = (json as { error?: ApiError } | null)?.error;
  return {
    ok: false,
    status: res.status,
    // Some refusals (422 clock decisions) carry a body with the reasons instead of an error.
    error: err ?? { code: `HTTP_${res.status}`, message: 'Something went wrong.', details: json },
    data: json as T,
  };
}

/** First validation message for a field, from a 400 VALIDATION error. */
export function fieldError(error: ApiError | null | undefined, path: string): string | null {
  if (!error || error.code !== 'VALIDATION' || !Array.isArray(error.details)) return null;
  const hit = (error.details as { path: string; message: string }[]).find((d) => d.path === path);
  return hit?.message ?? null;
}
