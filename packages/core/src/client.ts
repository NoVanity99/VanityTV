import { Jellyfin, type Api } from '@jellyfin/sdk';
import { API_VERSION, MINIMUM_VERSION } from '@jellyfin/sdk/lib/versions';
import { getSystemApi } from '@jellyfin/sdk/lib/utils/api/system-api';
import { getUserApi } from '@jellyfin/sdk/lib/utils/api/user-api';
import axios, { type AxiosInstance } from 'axios';
import { getOrCreateDeviceId } from './device';
import { AppError, toAppError } from './errors';
import type { ApiContext } from './library';
import { probeServer } from './server';
import { STORAGE_KEYS, readJson, writeJson, type KeyValueStorage } from './storage';
import type { ClientIdentity, ServerInfo, SessionState, StoredSession, UserSummary } from './types';

export interface VanityClientOptions {
  storage: KeyValueStorage;
  identity: ClientIdentity;
  /** Page protocol on the web ("https:"), used to detect mixed content. */
  pageProtocol?: string;
  /**
   * For apps built for one server: its address. The client connects to it by
   * itself and never reports 'needsServer'.
   */
  fixedServer?: string;
  requestTimeoutMs?: number;
  /** Override the HTTP layer (tests). */
  http?: AxiosInstance;
}

type Listener = (state: SessionState) => void;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isServerInfo(value: unknown): value is ServerInfo {
  return (
    isRecord(value) &&
    typeof value.address === 'string' &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.version === 'string'
  );
}

function isStoredSession(value: unknown): value is StoredSession {
  return (
    isRecord(value) &&
    typeof value.serverId === 'string' &&
    typeof value.userId === 'string' &&
    typeof value.userName === 'string' &&
    typeof value.accessToken === 'string' &&
    value.accessToken !== ''
  );
}

function sameAddress(a: string, b: string): boolean {
  const tidy = (value: string) => value.trim().replace(/\/+$/, '').toLowerCase();
  return tidy(a) === tidy(b);
}

interface UserDtoLike {
  Id?: string;
  Name?: string | null;
  PrimaryImageTag?: string | null;
  Policy?: { IsAdministrator?: boolean } | null;
}

function toUserSummary(dto: UserDtoLike | null | undefined, fallbackName = ''): UserSummary | null {
  if (!dto?.Id) return null;
  return {
    id: dto.Id,
    name: dto.Name || fallbackName,
    isAdministrator: dto.Policy?.IsAdministrator === true,
    primaryImageTag: dto.PrimaryImageTag ?? null,
  };
}

/**
 * Owns the connection to one Jellyfin server and one signed-in user:
 * which server, who is signed in, and the SDK `Api` object everything else
 * in core uses to make requests.
 */
export class VanityClient {
  /** Jellyfin version the bundled SDK was generated against. */
  static readonly sdkApiVersion: string = API_VERSION;
  static readonly minimumServerVersion: string = MINIMUM_VERSION;

  private readonly storage: KeyValueStorage;
  private readonly identity: ClientIdentity;
  private readonly pageProtocol?: string;
  private readonly fixedServer?: string;
  private readonly http: AxiosInstance;
  private readonly listeners = new Set<Listener>();
  private sdk: Jellyfin | null = null;
  private currentApi: Api | null = null;
  private state: SessionState = { status: 'starting' };

  constructor(options: VanityClientOptions) {
    this.storage = options.storage;
    this.identity = options.identity;
    this.pageProtocol = options.pageProtocol;
    this.fixedServer = options.fixedServer?.trim() || undefined;
    this.http = options.http ?? axios.create({ timeout: options.requestTimeoutMs ?? 15000 });

    // Any authenticated call can discover that the token was revoked or
    // expired; when that happens, drop the session so the UI can ask the
    // user to sign in again.
    this.http.interceptors.response.use(
      (response) => response,
      (error: unknown) => {
        if (this.state.status === 'signedIn' && toAppError(error).kind === 'unauthorized') {
          void this.expireSession();
        }
        return Promise.reject(error);
      },
    );
  }

  getState = (): SessionState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** SDK Api for the current server. Carries the access token when signed in. */
  get api(): Api {
    if (!this.currentApi) throw new AppError('unknown', 'Not connected to a server yet.');
    return this.currentApi;
  }

  /** Api plus user id for signed-in requests. Throws 'unauthorized' when signed out. */
  get context(): ApiContext {
    if (this.state.status !== 'signedIn' || !this.currentApi) {
      throw new AppError('unauthorized', 'You are not signed in.');
    }
    return { api: this.currentApi, userId: this.state.user.id };
  }

  /** Restores the saved server and session. Call once at launch, and again to retry. */
  async start(): Promise<SessionState> {
    this.setState({ status: 'starting' });

    const server = await readJson(this.storage, STORAGE_KEYS.server, isServerInfo);
    if (this.fixedServer && (!server || !sameAddress(server.address, this.fixedServer))) {
      try {
        // Leaves the client in 'needsSignIn' for the fixed server.
        await this.connect(this.fixedServer);
        return this.state;
      } catch (error) {
        const placeholder: ServerInfo = { address: this.fixedServer, id: '', name: '', version: '' };
        return this.setState({ status: 'unreachable', server: placeholder, error: toAppError(error) });
      }
    }
    if (!server) {
      this.currentApi = null;
      return this.setState({ status: 'needsServer' });
    }

    const session = await readJson(this.storage, STORAGE_KEYS.session, isStoredSession);
    if (!session || session.serverId !== server.id) {
      this.currentApi = await this.createApi(server.address);
      return this.setState({ status: 'needsSignIn', server });
    }

    const api = await this.createApi(server.address, session.accessToken);
    this.currentApi = api;
    try {
      const { data } = await getUserApi(api).getCurrentUser();
      const user = toUserSummary(data, session.userName);
      if (!user) throw new AppError('unknown', 'The server returned an unexpected user record.');
      return this.setState({ status: 'signedIn', server, user });
    } catch (error) {
      const appError = toAppError(error);
      if (appError.kind === 'unauthorized') {
        await this.storage.removeItem(STORAGE_KEYS.session);
        api.update({ accessToken: '' });
        return this.setState({ status: 'needsSignIn', server, notice: 'sessionExpired' });
      }
      // Keep the session: the server being down is not a reason to sign out.
      return this.setState({ status: 'unreachable', server, error: appError });
    }
  }

  /** Validates a server address and, if it is a Jellyfin server, remembers it. */
  async connect(addressInput: string): Promise<ServerInfo> {
    const sdk = await this.getSdk();
    const server = await probeServer(addressInput, {
      minimumVersion: MINIMUM_VERSION,
      pageProtocol: this.pageProtocol,
      fetchPublicInfo: async (address) => {
        const api = sdk.createApi(address, undefined, this.http);
        return (await getSystemApi(api).getPublicSystemInfo()).data;
      },
    });

    await this.storage.removeItem(STORAGE_KEYS.session);
    await writeJson(this.storage, STORAGE_KEYS.server, server);
    this.currentApi = await this.createApi(server.address);
    this.setState({ status: 'needsSignIn', server });
    return server;
  }

  /** Signs in. The password is sent to the server and then discarded. */
  async signIn(username: string, password: string): Promise<UserSummary> {
    const server = this.requireServer();
    const name = username.trim();
    if (!name) throw new AppError('invalidCredentials', 'Enter your username.');

    const api = await this.createApi(server.address);
    let result;
    try {
      result = (await api.authenticateUserByName(name, password)).data;
    } catch (error) {
      const appError = toAppError(error);
      if (appError.kind === 'unauthorized') {
        throw new AppError('invalidCredentials', 'Wrong username or password.', { status: 401 });
      }
      throw appError;
    }

    const user = toUserSummary(result.User, name);
    if (!result.AccessToken || !user) {
      throw new AppError('unknown', 'The server accepted the sign-in but did not return a session.');
    }

    const session: StoredSession = {
      serverId: server.id,
      userId: user.id,
      userName: user.name,
      accessToken: result.AccessToken,
    };
    await writeJson(this.storage, STORAGE_KEYS.session, session);
    api.update({ accessToken: result.AccessToken });
    this.currentApi = api;
    this.setState({ status: 'signedIn', server, user });
    return user;
  }

  /** Ends the session on the server (best effort) and forgets the token. */
  async signOut(): Promise<void> {
    const server = this.requireServer();
    const api = this.currentApi;
    // Leave "signedIn" first so a 401 from the logout call is not treated as an expiry.
    this.setState({ status: 'needsSignIn', server });
    await this.storage.removeItem(STORAGE_KEYS.session);
    if (api?.accessToken) {
      try {
        await api.logout();
      } catch {
        // The token is gone locally either way.
      }
      api.update({ accessToken: '' });
    }
  }

  /** Forgets the server (and any session) so a different one can be entered. */
  async forgetServer(): Promise<void> {
    if (this.state.status === 'signedIn') await this.signOut();
    await this.storage.removeItem(STORAGE_KEYS.session);
    await this.storage.removeItem(STORAGE_KEYS.server);
    this.currentApi = null;
    this.setState({ status: 'needsServer' });
  }

  private async expireSession(): Promise<void> {
    if (this.state.status !== 'signedIn') return;
    const { server } = this.state;
    this.setState({ status: 'needsSignIn', server, notice: 'sessionExpired' });
    this.currentApi?.update({ accessToken: '' });
    await this.storage.removeItem(STORAGE_KEYS.session);
  }

  private requireServer(): ServerInfo {
    if (this.state.status === 'starting' || this.state.status === 'needsServer' || !this.state.server.id) {
      throw new AppError('unknown', 'Connect to a server first.');
    }
    return this.state.server;
  }

  private async getSdk(): Promise<Jellyfin> {
    if (!this.sdk) {
      const id = await getOrCreateDeviceId(this.storage);
      this.sdk = new Jellyfin({
        clientInfo: { name: this.identity.clientName, version: this.identity.clientVersion },
        deviceInfo: { name: this.identity.deviceName, id },
      });
    }
    return this.sdk;
  }

  private async createApi(address: string, accessToken?: string): Promise<Api> {
    return (await this.getSdk()).createApi(address, accessToken, this.http);
  }

  private setState(next: SessionState): SessionState {
    this.state = next;
    this.listeners.forEach((listener) => listener(next));
    return next;
  }
}
