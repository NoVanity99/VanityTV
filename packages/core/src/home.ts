import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api';
import { getShowApi } from '@jellyfin/sdk/lib/utils/api/show-api';
import { mapItem, type MediaItem } from './items';
import { CARD_FIELDS, CARD_IMAGE_OPTIONS, itemKindFor, type ApiContext, type Library } from './library';

const images = () => ({ ...CARD_IMAGE_OPTIONS, enableImageTypes: [...CARD_IMAGE_OPTIONS.enableImageTypes] });

/** Partly watched movies and episodes, most recently watched first. */
export async function getContinueWatching({ api, userId }: ApiContext, limit = 12): Promise<MediaItem[]> {
  const { data } = await getLibraryApi(api).getResumeItems({
    userId,
    limit,
    mediaTypes: ['Video'],
    fields: CARD_FIELDS,
    enableTotalRecordCount: false,
    ...images(),
  });
  return (data.Items ?? []).map(mapItem);
}

/** The next unwatched episode of each series the user is following. */
export async function getNextUp({ api, userId }: ApiContext, limit = 24): Promise<MediaItem[]> {
  const { data } = await getShowApi(api).getNextUp({
    userId,
    limit,
    fields: CARD_FIELDS,
    // Episodes that are partly watched already appear under Continue Watching.
    enableResumable: false,
    enableRewatching: false,
    enableTotalRecordCount: false,
    ...images(),
  });
  return (data.Items ?? []).map(mapItem);
}

/** Newest movies or series in one library. */
export async function getRecentlyAdded({ api, userId }: ApiContext, library: Library, limit = 16): Promise<MediaItem[]> {
  const { data } = await getLibraryApi(api).getLatestMedia({
    userId,
    parentId: library.id,
    includeItemTypes: [itemKindFor(library.kind)],
    limit,
    fields: CARD_FIELDS,
    // For TV libraries, return the series rather than each new episode.
    groupItems: true,
    ...images(),
  });
  return data.map(mapItem);
}
