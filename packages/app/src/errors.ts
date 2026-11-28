/**
 * Application errors. Route handlers map `status` to the HTTP status code and
 * send `{ error: { code, message, details } }`.
 */
export class AppError extends Error {
  override readonly name: string = 'AppError';
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  override readonly name = 'ValidationError';
  constructor(message: string, details?: unknown) {
    super(400, 'VALIDATION', message, details);
  }
}

export class UnauthorizedError extends AppError {
  override readonly name = 'UnauthorizedError';
  constructor(message = 'sign in required', code = 'UNAUTHENTICATED') {
    super(401, code, message);
  }
}

export class ForbiddenError extends AppError {
  override readonly name = 'ForbiddenError';
  constructor(message = 'not permitted') {
    super(403, 'FORBIDDEN', message);
  }
}

/**
 * Also used when a record exists but is outside the actor's scope, so that a
 * nurse cannot even learn that another nurse's shift or timesheet exists.
 */
export class NotFoundError extends AppError {
  override readonly name = 'NotFoundError';
  constructor(message = 'not found') {
    super(404, 'NOT_FOUND', message);
  }
}

export class ConflictError extends AppError {
  override readonly name = 'ConflictError';
  constructor(message: string, details?: unknown) {
    super(409, 'CONFLICT', message, details);
  }
}

/** A business rule refused the action (gate not met, outside geofence...). */
export class BlockedError extends AppError {
  override readonly name = 'BlockedError';
  constructor(message: string, details?: unknown) {
    super(422, 'BLOCKED', message, details);
  }
}

/**
 * A soft warning the caller must acknowledge before the action goes ahead
 * (clinical-keyword warning, BR-13 fatigue warning). Never a silent block:
 * the response says exactly what to acknowledge.
 */
export class WarningRequiredError extends AppError {
  override readonly name = 'WarningRequiredError';
  constructor(code: string, message: string, details: unknown) {
    super(409, code, message, details);
  }
}

export class TooManyRequestsError extends AppError {
  override readonly name = 'TooManyRequestsError';
  readonly retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds: number) {
    super(429, 'RATE_LIMITED', message, { retryAfterSeconds });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
