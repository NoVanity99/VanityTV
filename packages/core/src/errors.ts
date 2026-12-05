/** Every failure the UI needs to tell apart. */
export type AppErrorKind =
  | 'invalidAddress' // the text the user typed is not a usable address
  | 'mixedContent' // https page trying to call an http server
  | 'network' // no response at all: offline, DNS, refused, or blocked by CORS
  | 'timeout'
  | 'notJellyfin' // something answered, but it is not a Jellyfin server
  | 'unsupportedVersion' // Jellyfin server older than the SDK supports
  | 'invalidCredentials'
  | 'unauthorized' // token missing, revoked or expired
  | 'forbidden'
  | 'notFound'
  | 'server' // 5xx
  | 'playback' // the server or the device cannot play this item
  | 'unknown';

export class AppError extends Error {
  readonly kind: AppErrorKind;
  readonly status?: number;
  readonly original?: unknown;

  constructor(kind: AppErrorKind, message: string, extra?: { status?: number; original?: unknown }) {
    super(message);
    this.name = 'AppError';
    this.kind = kind;
    this.status = extra?.status;
    this.original = extra?.original;
  }
}

interface HttpErrorLike {
  isAxiosError?: boolean;
  code?: string;
  message?: string;
  response?: { status?: number };
}

/** Normalises anything thrown by the SDK/axios into an AppError. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  const e = (typeof error === 'object' && error !== null ? error : {}) as HttpErrorLike;
  const status = e.response?.status;

  if (typeof status === 'number') {
    const extra = { status, original: error };
    if (status === 401) return new AppError('unauthorized', 'Your session is no longer valid.', extra);
    if (status === 403) return new AppError('forbidden', 'You do not have access to this.', extra);
    if (status === 404) return new AppError('notFound', 'Not found on the server.', extra);
    if (status >= 500) return new AppError('server', `The server reported an error (${status}).`, extra);
    return new AppError('unknown', `Unexpected response from the server (${status}).`, extra);
  }

  if (e.code === 'ECONNABORTED' || e.code === 'ETIMEDOUT') {
    return new AppError('timeout', 'The server took too long to respond.', { original: error });
  }
  if (e.isAxiosError) {
    // A request that never got a response. Browsers deliberately hide whether
    // this was DNS, a refused connection or a CORS rejection.
    return new AppError('network', 'Could not reach the server.', { original: error });
  }

  const message = typeof e.message === 'string' && e.message ? e.message : 'Something went wrong.';
  return new AppError('unknown', message, { original: error });
}
