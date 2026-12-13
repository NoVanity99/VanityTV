import { getShowApi } from '@jellyfin/sdk/lib/utils/api/show-api';
import { mapItem, type MediaItem } from '../items';
import { CARD_IMAGE_OPTIONS, type ApiContext } from '../library';

/** The item that comes right after `currentId` in a list, or null. */
export function pickFollowing<T extends { id: string }>(items: readonly T[], currentId: string): T | null {
  const index = items.findIndex((item) => item.id === currentId);
  return index >= 0 ? (items[index + 1] ?? null) : null;
}

/** The episode that follows this one in its series (crossing into the next season), or null at the end. */
export async function getEpisodeAfter({ api, userId }: ApiContext, episode: Pick<MediaItem, 'id' | 'seriesId'>): Promise<MediaItem | null> {
  if (!episode.seriesId) return null;
  const { data } = await getShowApi(api).getEpisodes({
    seriesId: episode.seriesId,
    userId,
    adjacentTo: episode.id,
    ...CARD_IMAGE_OPTIONS,
    enableImageTypes: [...CARD_IMAGE_OPTIONS.enableImageTypes],
  });
  return pickFollowing((data.Items ?? []).map(mapItem), episode.id);
}

export interface EpisodeNeighbors {
  previous: MediaItem | null;
  next: MediaItem | null;
}

/** The episodes on either side of this one, for "previous" and "next" links. */
export async function getEpisodeNeighbors({ api, userId }: ApiContext, episode: Pick<MediaItem, 'id' | 'seriesId'>): Promise<EpisodeNeighbors> {
  if (!episode.seriesId) return { previous: null, next: null };
  const { data } = await getShowApi(api).getEpisodes({
    seriesId: episode.seriesId,
    userId,
    adjacentTo: episode.id,
    ...CARD_IMAGE_OPTIONS,
    enableImageTypes: [...CARD_IMAGE_OPTIONS.enableImageTypes],
  });
  const items = (data.Items ?? []).map(mapItem);
  const index = items.findIndex((item) => item.id === episode.id);
  if (index < 0) return { previous: null, next: null };
  return { previous: items[index - 1] ?? null, next: items[index + 1] ?? null };
}
