import { rememberSearch } from '@vanitytv/core';

const KEY = 'vanitytv.recentSearches';

/** What the viewer searched for lately, newest first. Kept on this device only. */
export function getRecentSearches(): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

function save(list: string[]): string[] {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage full or blocked: the list just will not persist.
  }
  return list;
}

export const addRecentSearch = (term: string): string[] => save(rememberSearch(getRecentSearches(), term));
export const clearRecentSearches = (): string[] => save([]);
