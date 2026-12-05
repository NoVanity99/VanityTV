import type { AppError } from './errors';

export interface ServerInfo {
  /** Base URL, no trailing slash. */
  address: string;
  id: string;
  name: string;
  version: string;
}

export interface UserSummary {
  id: string;
  name: string;
  isAdministrator: boolean;
  primaryImageTag: string | null;
}

/** What is persisted for a signed-in user. Never contains the password. */
export interface StoredSession {
  serverId: string;
  userId: string;
  userName: string;
  accessToken: string;
}

export type SessionState =
  /** Reading saved server/session and checking it against the server. */
  | { status: 'starting' }
  | { status: 'needsServer' }
  | { status: 'needsSignIn'; server: ServerInfo; notice?: 'sessionExpired' }
  | { status: 'signedIn'; server: ServerInfo; user: UserSummary }
  /** A saved session exists but the server could not be reached to confirm it. */
  | { status: 'unreachable'; server: ServerInfo; error: AppError };

export interface ClientIdentity {
  /** Shown in the Jellyfin dashboard, e.g. "VanityTV Web". */
  clientName: string;
  clientVersion: string;
  /** Shown in the Jellyfin dashboard, e.g. "Chrome on Windows". */
  deviceName: string;
}
