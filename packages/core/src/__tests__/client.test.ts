import { describe, expect, it } from 'vitest';
import { VanityClient } from '../client';
import { toAppError } from '../errors';
import { getOrCreateDeviceId } from '../device';
import { MemoryStorage, STORAGE_KEYS } from '../storage';
import { getUserApi } from '@jellyfin/sdk/lib/utils/api/user-api';
import { PUBLIC_INFO, USER, fakeHttp, type Handler } from './fakeServer';

const identity = { clientName: 'VanityTV Test', clientVersion: '0.0.1', deviceName: 'Vitest' };
const ADDRESS = 'http://media.test:8096';

const happyServer: Handler = (req) => {
  if (req.url.endsWith('/System/Info/Public')) return { status: 200, data: PUBLIC_INFO };
  if (req.url.endsWith('/Users/AuthenticateByName')) {
    const body = req.body as { Username: string; Pw: string };
    return body.Pw === 'correct'
      ? { status: 200, data: { AccessToken: 'token-123', User: USER } }
      : { status: 401 };
  }
  if (req.url.endsWith('/Users/Me')) {
    return req.authorization.includes('Token="token-123"') ? { status: 200, data: USER } : { status: 401 };
  }
  if (req.url.endsWith('/Sessions/Logout')) return { status: 204 };
  return { status: 404 };
};

function setup(handler: Handler = happyServer, storage = new MemoryStorage()) {
  const { http, requests } = fakeHttp(handler);
  const client = new VanityClient({ storage, identity, http });
  return { client, storage, requests };
}

async function signedIn(handler: Handler = happyServer) {
  const ctx = setup(handler);
  await ctx.client.start();
  await ctx.client.connect(ADDRESS);
  await ctx.client.signIn('jordan', 'correct');
  return ctx;
}

describe('device id', () => {
  it('is created once and then reused', async () => {
    const storage = new MemoryStorage();
    const first = await getOrCreateDeviceId(storage);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(await getOrCreateDeviceId(storage)).toBe(first);
  });
});

describe('VanityClient', () => {
  it('asks for a server on first launch', async () => {
    const { client } = setup();
    expect((await client.start()).status).toBe('needsServer');
  });

  it('connects, remembers the server and moves on to sign-in', async () => {
    const { client, storage } = setup();
    await client.start();
    const server = await client.connect(`${ADDRESS}/web/`);
    expect(server).toEqual({ address: ADDRESS, id: 'server-1', name: 'Living Room', version: '10.11.0' });
    expect(client.getState()).toEqual({ status: 'needsSignIn', server });
    expect(JSON.parse(storage.getItem(STORAGE_KEYS.server) as string)).toEqual(server);
  });

  it('does not remember a server that failed validation', async () => {
    const { client, storage } = setup(() => 'networkError');
    await client.start();
    await expect(client.connect(ADDRESS)).rejects.toMatchObject({ kind: 'network' });
    expect(storage.getItem(STORAGE_KEYS.server)).toBeNull();
    expect(client.getState().status).toBe('needsServer');
  });

  it('signs in, stores the token and device id but never the password', async () => {
    const { client, storage, requests } = await signedIn();
    expect(client.getState()).toMatchObject({ status: 'signedIn', user: { id: 'user-1', name: 'jordan', isAdministrator: true } });

    const session = JSON.parse(storage.getItem(STORAGE_KEYS.session) as string);
    expect(session).toEqual({ serverId: 'server-1', userId: 'user-1', userName: 'jordan', accessToken: 'token-123' });
    const everythingStored = storage.keys().map((k) => storage.getItem(k)).join('\n');
    expect(everythingStored).not.toContain('correct');

    const deviceId = storage.getItem(STORAGE_KEYS.deviceId) as string;
    const auth = requests.find((r) => r.url.endsWith('/Users/AuthenticateByName'))?.authorization ?? '';
    expect(auth).toContain('Client="VanityTV%20Test"');
    expect(auth).toContain(`DeviceId="${deviceId}"`);
    expect(client.api.accessToken).toBe('token-123');
  });

  it('reports wrong credentials without changing state', async () => {
    const { client, storage } = setup();
    await client.start();
    await client.connect(ADDRESS);
    await expect(client.signIn('jordan', 'nope')).rejects.toMatchObject({ kind: 'invalidCredentials' });
    expect(client.getState().status).toBe('needsSignIn');
    expect(storage.getItem(STORAGE_KEYS.session)).toBeNull();
  });

  it('restores a saved session on the next launch with the same device id', async () => {
    const first = await signedIn();
    const second = setup(happyServer, first.storage);
    const state = await second.client.start();
    expect(state).toMatchObject({ status: 'signedIn', user: { name: 'jordan' } });
    const deviceId = first.storage.getItem(STORAGE_KEYS.deviceId) as string;
    expect(second.requests[0]?.authorization).toContain(`DeviceId="${deviceId}"`);
  });

  it('treats a rejected saved token as an expired session', async () => {
    const first = await signedIn();
    const second = setup((req) => (req.url.endsWith('/Users/Me') ? { status: 401 } : happyServer(req)), first.storage);
    expect(await second.client.start()).toMatchObject({ status: 'needsSignIn', notice: 'sessionExpired' });
    expect(first.storage.getItem(STORAGE_KEYS.session)).toBeNull();
    expect(first.storage.getItem(STORAGE_KEYS.server)).not.toBeNull();
  });

  it('keeps the session when the server is unreachable at launch', async () => {
    const first = await signedIn();
    const second = setup(() => 'networkError', first.storage);
    expect(await second.client.start()).toMatchObject({ status: 'unreachable', error: { kind: 'network' } });
    expect(first.storage.getItem(STORAGE_KEYS.session)).not.toBeNull();
  });

  it('expires the session when any later call returns 401', async () => {
    let revoked = false;
    const { client, storage } = await signedIn((req) =>
      revoked && req.url.endsWith('/Users/Me') ? { status: 401 } : happyServer(req),
    );
    revoked = true;
    const error = await getUserApi(client.api).getCurrentUser().catch(toAppError);
    expect(error).toMatchObject({ kind: 'unauthorized' });
    await Promise.resolve();
    expect(client.getState()).toMatchObject({ status: 'needsSignIn', notice: 'sessionExpired' });
    expect(storage.getItem(STORAGE_KEYS.session)).toBeNull();
  });

  it('signs out: tells the server, forgets the token, keeps the server', async () => {
    const { client, storage, requests } = await signedIn();
    await client.signOut();
    expect(requests.some((r) => r.url.endsWith('/Sessions/Logout') && r.authorization.includes('token-123'))).toBe(true);
    expect(client.getState()).toMatchObject({ status: 'needsSignIn' });
    expect(client.getState()).not.toHaveProperty('notice');
    expect(storage.getItem(STORAGE_KEYS.session)).toBeNull();
    expect(storage.getItem(STORAGE_KEYS.server)).not.toBeNull();
    expect(client.api.accessToken).toBe('');
  });

  it('forgets the server on request', async () => {
    const { client, storage } = await signedIn();
    await client.forgetServer();
    expect(client.getState().status).toBe('needsServer');
    expect(storage.keys()).toEqual([STORAGE_KEYS.deviceId]);
  });

  it('notifies subscribers of state changes', async () => {
    const { client } = setup();
    const seen: string[] = [];
    const unsubscribe = client.subscribe((s) => seen.push(s.status));
    await client.start();
    await client.connect(ADDRESS);
    unsubscribe();
    await client.signIn('jordan', 'correct');
    expect(seen).toEqual(['starting', 'needsServer', 'needsSignIn']);
  });
});

describe('fixed server', () => {
  function fixedSetup(handler: Handler = happyServer, storage = new MemoryStorage()) {
    const { http, requests } = fakeHttp(handler);
    const client = new VanityClient({ storage, identity, http, fixedServer: `${ADDRESS}/` });
    return { client, storage, requests };
  }

  it('connects by itself and asks for sign-in', async () => {
    const { client } = fixedSetup();
    const state = await client.start();
    expect(state.status).toBe('needsSignIn');
    if (state.status === 'needsSignIn') expect(state.server.address).toBe(ADDRESS);
  });

  it('keeps the session on later launches', async () => {
    const storage = new MemoryStorage();
    const first = fixedSetup(happyServer, storage);
    await first.client.start();
    await first.client.signIn('jordan', 'correct');
    const second = fixedSetup(happyServer, storage);
    expect((await second.client.start()).status).toBe('signedIn');
    expect(second.requests.some((r) => r.url.endsWith('/System/Info/Public'))).toBe(false);
  });

  it('replaces a different remembered server', async () => {
    const storage = new MemoryStorage();
    const other = setup(happyServer, storage);
    await other.client.start();
    await other.client.connect('http://other.test:8096');
    const { client } = fixedSetup(happyServer, storage);
    const state = await client.start();
    expect(state.status === 'needsSignIn' && state.server.address).toBe(ADDRESS);
  });

  it('reports unreachable, and can retry, when the server is down', async () => {
    let up = false;
    const { client } = fixedSetup((req) => (up ? happyServer(req) : { status: 503 }));
    const state = await client.start();
    expect(state.status).toBe('unreachable');
    await expect(client.signIn('jordan', 'correct')).rejects.toThrow();
    up = true;
    expect((await client.start()).status).toBe('needsSignIn');
  });
});
