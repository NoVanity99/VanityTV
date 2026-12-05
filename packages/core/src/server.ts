import { AppError, toAppError } from './errors';
import type { ServerInfo } from './types';

const SCHEME_RE = /^([a-z][a-z0-9+.-]*):\/\//i;
const ADDRESS_RE = /^(https?):\/\/([^/?#\s]+)([^?#\s]*)/i;

/**
 * Turns what the user typed into the base URLs worth trying, best first.
 * "media.example.com:8096/web/" -> ["https://media.example.com:8096", "http://media.example.com:8096"]
 */
export function addressCandidates(input: string): string[] {
  const text = input.trim();
  if (!text) throw new AppError('invalidAddress', 'Enter your server address.');
  if (/\s/.test(text)) throw new AppError('invalidAddress', 'A server address cannot contain spaces.');

  const scheme = SCHEME_RE.exec(text)?.[1]?.toLowerCase();
  if (scheme && scheme !== 'http' && scheme !== 'https') {
    throw new AppError('invalidAddress', 'The address must start with http:// or https://.');
  }

  const withSchemes = scheme ? [text] : [`https://${text}`, `http://${text}`];
  return withSchemes.map((candidate) => {
    const match = ADDRESS_RE.exec(candidate);
    const host = match?.[2];
    if (!match || !host || host.startsWith(':') || host.includes('@')) {
      throw new AppError('invalidAddress', 'That does not look like a server address.');
    }
    const port = /:(\d*)$/.exec(host.replace(/^\[.*\]/, ''))?.[1];
    if (port !== undefined && (port === '' || Number(port) > 65535)) {
      throw new AppError('invalidAddress', 'The port number is not valid.');
    }
    // People paste the address of the stock web UI; drop that part.
    const path = (match[3] ?? '').replace(/\/web(\/.*)?$/i, '').replace(/\/+$/, '');
    return `${(match[1] as string).toLowerCase()}://${host.toLowerCase()}${path}`;
  });
}

/** True when a page on `pageProtocol` (e.g. "https:") is not allowed to call `address`. */
export function isMixedContent(pageProtocol: string, address: string): boolean {
  if (pageProtocol !== 'https:' || !/^http:\/\//i.test(address)) return false;
  // Browsers exempt loopback from mixed-content blocking.
  return !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(address);
}

/** Compares dotted versions. Returns <0, 0 or >0. Non-numeric parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.');
  const pb = b.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = parseInt(pa[i] ?? '0', 10) || 0;
    const nb = parseInt(pb[i] ?? '0', 10) || 0;
    if (na !== nb) return na - nb;
  }
  return 0;
}

export interface ProbeOptions {
  /** Fetches GET {address}/System/Info/Public and returns the parsed body. */
  fetchPublicInfo: (address: string) => Promise<unknown>;
  /** Oldest Jellyfin version the SDK supports. */
  minimumVersion: string;
  /** Set to the page protocol on the web ("https:") to catch mixed content up front. */
  pageProtocol?: string;
}

function parsePublicInfo(address: string, body: unknown): ServerInfo | null {
  if (typeof body !== 'object' || body === null) return null;
  const info = body as { Id?: unknown; Version?: unknown; ServerName?: unknown };
  if (typeof info.Id !== 'string' || !info.Id || typeof info.Version !== 'string') return null;
  return {
    address,
    id: info.Id,
    version: info.Version,
    name: typeof info.ServerName === 'string' && info.ServerName ? info.ServerName : 'Jellyfin',
  };
}

/**
 * Finds the Jellyfin server behind what the user typed. Tries each candidate
 * address in order and reports the most useful failure if none works.
 */
export async function probeServer(input: string, options: ProbeOptions): Promise<ServerInfo> {
  const candidates = addressCandidates(input);
  const usable = options.pageProtocol
    ? candidates.filter((c) => !isMixedContent(options.pageProtocol as string, c))
    : candidates;

  if (usable.length === 0) {
    throw new AppError(
      'mixedContent',
      'This page was loaded over HTTPS, so the browser will not let it talk to an http:// server.',
    );
  }

  let failure: AppError | null = null;
  for (const address of usable) {
    try {
      const server = parsePublicInfo(address, await options.fetchPublicInfo(address));
      if (!server) {
        failure = new AppError('notJellyfin', 'Something answered at that address, but it is not a Jellyfin server.');
        continue;
      }
      if (compareVersions(server.version, options.minimumVersion) < 0) {
        throw new AppError(
          'unsupportedVersion',
          `This server runs Jellyfin ${server.version}. VanityTV needs ${options.minimumVersion} or newer.`,
        );
      }
      return server;
    } catch (error) {
      const appError = toAppError(error);
      if (appError.kind === 'unsupportedVersion') throw appError;
      // A reachable-but-wrong answer is more informative than "could not connect".
      if (!failure || failure.kind === 'network' || failure.kind === 'timeout') {
        failure =
          appError.status !== undefined
            ? new AppError('notJellyfin', 'Something answered at that address, but it is not a Jellyfin server.', {
                status: appError.status,
              })
            : appError;
      }
    }
  }
  throw failure ?? new AppError('network', 'Could not reach the server.');
}
