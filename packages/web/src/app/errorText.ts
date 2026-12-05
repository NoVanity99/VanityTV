import { toAppError, type AppErrorKind } from '@vanitytv/core';

export interface ErrorText {
  title: string;
  detail?: string;
}

const NETWORK_DETAIL =
  'Check the address and port, and that the server is running and reachable from this device. ' +
  'If the address opens in a browser tab but not here, the server is rejecting cross-origin requests.';

const DETAILS: Partial<Record<AppErrorKind, string>> = {
  network: NETWORK_DETAIL,
  timeout: 'The server did not answer in time. It may be busy, asleep or unreachable from this network.',
  mixedContent:
    'Use an https:// address for the server, or open VanityTV from an http:// address or a packaged app.',
  notJellyfin: 'Check the port, and any base path your server is configured with.',
  playback: 'Check the file plays in another Jellyfin app. If it does not, the problem is with the file or the server.',
  server: 'Try again in a moment. If it keeps happening, check the server log.',
};

/** Turns any thrown value into text a person can act on. */
export function describeError(error: unknown): ErrorText {
  const appError = toAppError(error);
  return { title: appError.message, detail: DETAILS[appError.kind] };
}
