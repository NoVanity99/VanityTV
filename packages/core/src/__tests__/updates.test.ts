import { describe, expect, it } from 'vitest';
import { checkForUpdate, parseRelease, pickAsset } from '../updates';

const base = 'https://github.com/owner/app/releases/download/v0.2.7';
const RELEASE = {
  tag_name: 'v0.2.7',
  html_url: 'https://github.com/owner/app/releases/tag/v0.2.7',
  body: 'Fixes',
  assets: [
    { name: 'VanityTV-0.2.7-win-x64.exe', browser_download_url: `${base}/VanityTV-0.2.7-win-x64.exe`, size: 10 },
    { name: 'VanityTV-0.2.7-mac-arm64.dmg', browser_download_url: `${base}/VanityTV-0.2.7-mac-arm64.dmg`, size: 11 },
    { name: 'VanityTV-0.2.7-mac-x64.dmg', browser_download_url: `${base}/VanityTV-0.2.7-mac-x64.dmg`, size: 12 },
    { name: 'VanityTV-0.2.7-android.apk', browser_download_url: `${base}/VanityTV-0.2.7-android.apk`, size: 13 },
    { name: 'broken' },
  ],
};

const check = (currentVersion: string, target: 'windows' | 'mac-arm64' | 'mac-x64' | 'android', body: unknown = RELEASE) =>
  checkForUpdate({ repository: 'owner/app', currentVersion, target, fetchJson: async () => body });

describe('parseRelease', () => {
  it('reads version and assets, skipping malformed entries', () => {
    const release = parseRelease(RELEASE);
    expect(release?.version).toBe('0.2.7');
    expect(release?.assets).toHaveLength(4);
  });

  it('rejects bodies that are not a release', () => {
    expect(parseRelease(null)).toBeNull();
    expect(parseRelease({ message: 'Not Found' })).toBeNull();
    expect(parseRelease({ tag_name: 'nightly' })).toBeNull();
  });
});

describe('pickAsset', () => {
  it('matches the installer for each platform', () => {
    const release = parseRelease(RELEASE)!;
    expect(pickAsset(release, 'windows')?.size).toBe(10);
    expect(pickAsset(release, 'mac-arm64')?.size).toBe(11);
    expect(pickAsset(release, 'mac-x64')?.size).toBe(12);
    expect(pickAsset(release, 'android')?.size).toBe(13);
  });
});

describe('checkForUpdate', () => {
  it('offers a newer release', async () => {
    const update = await check('0.2.6', 'android');
    expect(update?.version).toBe('0.2.7');
    expect(update?.asset.downloadUrl).toBe(`${base}/VanityTV-0.2.7-android.apk`);
  });

  it('compares versions numerically', async () => {
    expect(await check('0.2.10', 'windows')).toBeNull();
    expect((await check('0.1.99', 'windows'))?.version).toBe('0.2.7');
  });

  it('stays quiet when current or ahead', async () => {
    expect(await check('0.2.7', 'windows')).toBeNull();
    expect(await check('1.0.0', 'windows')).toBeNull();
  });

  it('stays quiet when the release has no installer for this platform', async () => {
    expect(await check('0.1.0', 'windows', { ...RELEASE, assets: [] })).toBeNull();
  });

  it('asks the releases endpoint of the given repository', async () => {
    let asked = '';
    await checkForUpdate({
      repository: 'owner/app',
      currentVersion: '0.1.0',
      target: 'windows',
      fetchJson: async (url) => {
        asked = url;
        return RELEASE;
      },
    });
    expect(asked).toBe('https://api.github.com/repos/owner/app/releases/latest');
  });
});
