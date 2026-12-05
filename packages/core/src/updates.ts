import axios from 'axios';
import { compareVersions } from './server';

/** Which installer a running app needs. */
export type UpdateTarget = 'windows' | 'mac-arm64' | 'mac-x64' | 'android';

export interface ReleaseAsset {
  name: string;
  downloadUrl: string;
  size: number;
}

export interface ReleaseInfo {
  /** Without the leading "v" of the tag. */
  version: string;
  notes: string;
  pageUrl: string;
  assets: ReleaseAsset[];
}

export interface AvailableUpdate {
  version: string;
  notes: string;
  pageUrl: string;
  asset: ReleaseAsset;
}

export interface UpdateCheckOptions {
  /** GitHub repository that publishes the releases, as "owner/name". */
  repository: string;
  currentVersion: string;
  target: UpdateTarget;
  /** Override the HTTP call (tests). Resolves to the parsed JSON body. */
  fetchJson?: (url: string) => Promise<unknown>;
}

const ASSET_SUFFIX: Record<UpdateTarget, string> = {
  windows: '-win-x64.exe',
  'mac-arm64': '-mac-arm64.dmg',
  'mac-x64': '-mac-x64.dmg',
  android: '-android.apk',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Reads the body of GitHub's "latest release" endpoint. */
export function parseRelease(body: unknown): ReleaseInfo | null {
  if (!isRecord(body) || typeof body.tag_name !== 'string') return null;
  const version = body.tag_name.replace(/^v/i, '');
  if (!/^\d+(\.\d+)*$/.test(version)) return null;
  const assets: ReleaseAsset[] = [];
  if (Array.isArray(body.assets)) {
    for (const asset of body.assets) {
      if (isRecord(asset) && typeof asset.name === 'string' && typeof asset.browser_download_url === 'string') {
        assets.push({
          name: asset.name,
          downloadUrl: asset.browser_download_url,
          size: typeof asset.size === 'number' ? asset.size : 0,
        });
      }
    }
  }
  return {
    version,
    notes: typeof body.body === 'string' ? body.body : '',
    pageUrl: typeof body.html_url === 'string' ? body.html_url : '',
    assets,
  };
}

export function pickAsset(release: ReleaseInfo, target: UpdateTarget): ReleaseAsset | null {
  const suffix = ASSET_SUFFIX[target];
  return release.assets.find((asset) => asset.name.toLowerCase().endsWith(suffix)) ?? null;
}

async function defaultFetchJson(url: string): Promise<unknown> {
  const response = await axios.get<unknown>(url, {
    timeout: 15000,
    headers: { Accept: 'application/vnd.github+json' },
  });
  return response.data;
}

/**
 * Looks at the newest published release. Resolves to null when the app is
 * current, or when the release has no installer for this platform.
 */
export async function checkForUpdate(options: UpdateCheckOptions): Promise<AvailableUpdate | null> {
  const fetchJson = options.fetchJson ?? defaultFetchJson;
  const body = await fetchJson(`https://api.github.com/repos/${options.repository}/releases/latest`);
  const release = parseRelease(body);
  if (!release || compareVersions(release.version, options.currentVersion) <= 0) return null;
  const asset = pickAsset(release, options.target);
  if (!asset) return null;
  return { version: release.version, notes: release.notes, pageUrl: release.pageUrl, asset };
}
