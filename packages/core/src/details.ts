import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api';
import { getShowApi } from '@jellyfin/sdk/lib/utils/api/show-api';
import { getUserDataApi } from '@jellyfin/sdk/lib/utils/api/user-data-api';
import { mapItem, mapUserState, type MediaItem, type UserState } from './items';
import { CARD_IMAGE_OPTIONS, type ApiContext } from './library';

const images = () => ({ ...CARD_IMAGE_OPTIONS, enableImageTypes: [...CARD_IMAGE_OPTIONS.enableImageTypes] });

/** One item with everything a detail page shows. */
export async function getItem({ api, userId }: ApiContext, itemId: string): Promise<MediaItem> {
  const { data } = await getLibraryApi(api).getItem({ itemId, userId });
  return mapItem(data);
}

export async function getSeasons({ api, userId }: ApiContext, seriesId: string): Promise<MediaItem[]> {
  const { data } = await getShowApi(api).getSeasons({ seriesId, userId, ...images() });
  return (data.Items ?? []).map(mapItem);
}

export async function getEpisodes({ api, userId }: ApiContext, seriesId: string, seasonId: string): Promise<MediaItem[]> {
  const { data } = await getShowApi(api).getEpisodes({ seriesId, seasonId, userId, fields: ['Overview'], ...images() });
  return (data.Items ?? []).map(mapItem);
}

/** The episode to play when the user presses Play on a series: resume point or next unwatched. */
export async function getNextEpisode({ api, userId }: ApiContext, seriesId: string): Promise<MediaItem | null> {
  const { data } = await getShowApi(api).getNextUp({
    seriesId,
    userId,
    limit: 1,
    enableResumable: true,
    enableRewatching: false,
    enableTotalRecordCount: false,
    ...images(),
  });
  const first = data.Items?.[0];
  return first ? mapItem(first) : null;
}

/**
 * Which season a series page should open on: the one being watched, else
 * the first with something unwatched, else the first real season.
 */
export function pickSeason(seasons: readonly MediaItem[], nextEpisode: MediaItem | null): MediaItem | null {
  if (seasons.length === 0) return null;
  const current = nextEpisode ? seasons.find((s) => s.id === nextEpisode.seasonId) : undefined;
  if (current) return current;
  // "Specials" is season 0; do not open on it unless it is all there is.
  const regular = seasons.filter((s) => s.seasonNumber !== 0);
  const pool = regular.length > 0 ? regular : seasons;
  return pool.find((s) => !s.played) ?? (pool[0] as MediaItem);
}

/** Marks an item (or every episode of a series/season) watched or unwatched. */
export async function setPlayed({ api, userId }: ApiContext, itemId: string, played: boolean): Promise<UserState> {
  const userData = getUserDataApi(api);
  const { data } = played
    ? await userData.markPlayedItem({ itemId, userId })
    : await userData.markUnplayedItem({ itemId, userId });
  return mapUserState(data);
}

export async function setFavorite({ api, userId }: ApiContext, itemId: string, favorite: boolean): Promise<UserState> {
  const userData = getUserDataApi(api);
  const { data } = favorite
    ? await userData.markFavoriteItem({ itemId, userId })
    : await userData.unmarkFavoriteItem({ itemId, userId });
  return mapUserState(data);
}
