import { describe, expect, it } from 'vitest';
import { AppError } from '../errors';
import { addressCandidates, compareVersions, isMixedContent, probeServer } from '../server';

const kindOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as AppError).kind;
  }
  return 'no error';
};

describe('addressCandidates', () => {
  it('keeps an explicit scheme and strips trailing slashes', () => {
    expect(addressCandidates(' http://Media.Example.com:8096/ ')).toEqual(['http://media.example.com:8096']);
  });
  it('tries https then http when no scheme is given', () => {
    expect(addressCandidates('192.168.1.10:8096')).toEqual(['https://192.168.1.10:8096', 'http://192.168.1.10:8096']);
  });
  it('drops the stock web UI path, query and hash but keeps a base path', () => {
    expect(addressCandidates('https://example.com/jellyfin/web/index.html#/home?x=1')).toEqual([
      'https://example.com/jellyfin',
    ]);
    expect(addressCandidates('https://example.com/web/')).toEqual(['https://example.com']);
  });
  it('accepts IPv6 hosts', () => {
    expect(addressCandidates('http://[::1]:8096')).toEqual(['http://[::1]:8096']);
  });
  it('rejects unusable input', () => {
    expect(kindOf(() => addressCandidates('   '))).toBe('invalidAddress');
    expect(kindOf(() => addressCandidates('ftp://example.com'))).toBe('invalidAddress');
    expect(kindOf(() => addressCandidates('my server'))).toBe('invalidAddress');
    expect(kindOf(() => addressCandidates('http://'))).toBe('invalidAddress');
    expect(kindOf(() => addressCandidates('example.com:99999'))).toBe('invalidAddress');
    expect(kindOf(() => addressCandidates('example.com:'))).toBe('invalidAddress');
  });
});

describe('isMixedContent', () => {
  it('flags an https page calling an http server', () => {
    expect(isMixedContent('https:', 'http://example.com:8096')).toBe(true);
  });
  it('allows same-security and loopback combinations', () => {
    expect(isMixedContent('http:', 'http://example.com')).toBe(false);
    expect(isMixedContent('https:', 'https://example.com')).toBe(false);
    expect(isMixedContent('https:', 'http://localhost:8096')).toBe(false);
    expect(isMixedContent('file:', 'http://example.com')).toBe(false);
  });
});

describe('compareVersions', () => {
  it('orders numerically, not alphabetically', () => {
    expect(compareVersions('10.9.11', '10.10.0')).toBeLessThan(0);
    expect(compareVersions('10.10', '10.10.0')).toBe(0);
    expect(compareVersions('12.3.0', '10.11.1')).toBeGreaterThan(0);
  });
});

describe('probeServer', () => {
  const info = { Id: 'abc', ServerName: 'Home', Version: '10.11.0' };
  const base = { minimumVersion: '10.10.0' };

  it('returns the first candidate that answers like Jellyfin', async () => {
    const tried: string[] = [];
    const server = await probeServer('example.com:8096', {
      ...base,
      fetchPublicInfo: async (address) => {
        tried.push(address);
        if (address.startsWith('https')) throw { isAxiosError: true, code: 'ERR_NETWORK' };
        return info;
      },
    });
    expect(tried).toEqual(['https://example.com:8096', 'http://example.com:8096']);
    expect(server).toEqual({ address: 'http://example.com:8096', id: 'abc', name: 'Home', version: '10.11.0' });
  });

  it('reports network failure when nothing answers', async () => {
    await expect(
      probeServer('example.com', { ...base, fetchPublicInfo: async () => Promise.reject({ isAxiosError: true }) }),
    ).rejects.toMatchObject({ kind: 'network' });
  });

  it('reports notJellyfin for a web page or an HTTP error', async () => {
    await expect(
      probeServer('http://example.com', { ...base, fetchPublicInfo: async () => '<html></html>' }),
    ).rejects.toMatchObject({ kind: 'notJellyfin' });
    await expect(
      probeServer('http://example.com', {
        ...base,
        fetchPublicInfo: async () => Promise.reject({ isAxiosError: true, response: { status: 404 } }),
      }),
    ).rejects.toMatchObject({ kind: 'notJellyfin' });
  });

  it('rejects servers older than the SDK supports', async () => {
    await expect(
      probeServer('http://example.com', { ...base, fetchPublicInfo: async () => ({ ...info, Version: '10.8.13' }) }),
    ).rejects.toMatchObject({ kind: 'unsupportedVersion' });
  });

  it('refuses http servers from an https page without making a request', async () => {
    let calls = 0;
    const fetchPublicInfo = async () => {
      calls++;
      return info;
    };
    await expect(
      probeServer('http://example.com', { ...base, pageProtocol: 'https:', fetchPublicInfo }),
    ).rejects.toMatchObject({ kind: 'mixedContent' });
    expect(calls).toBe(0);
  });

  it('only tries https when the page is https and no scheme was typed', async () => {
    const tried: string[] = [];
    await probeServer('example.com', {
      ...base,
      pageProtocol: 'https:',
      fetchPublicInfo: async (address) => {
        tried.push(address);
        return info;
      },
    });
    expect(tried).toEqual(['https://example.com']);
  });
});
