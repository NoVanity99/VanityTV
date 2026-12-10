import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api';
import { getMediaSegmentApi } from '@jellyfin/sdk/lib/utils/api/media-segment-api';
import { TICKS_PER_SECOND, mapItem, type MediaItem } from './items';
import { CARD_FIELDS, CARD_IMAGE_OPTIONS, itemKindFor, type ApiContext, type Library } from './library';

const images = () => ({ ...CARD_IMAGE_OPTIONS, enableImageTypes: [...CARD_IMAGE_OPTIONS.enableImageTypes] });

/** Movies and shows the user marked as favorite, newest first. */
export async function getFavorites({ api, userId }: ApiContext, limit = 24): Promise<MediaItem[]> {
  const { data } = await getLibraryApi(api).getItems({
    userId,
    recursive: true,
    isFavorite: true,
    includeItemTypes: ['Movie', 'Series'],
    sortBy: ['DateCreated'],
    sortOrder: ['Descending'],
    limit,
    fields: CARD_FIELDS,
    enableTotalRecordCount: false,
    ...images(),
  });
  return (data.Items ?? []).map(mapItem);
}

/** Titles the server considers close to this one. */
export async function getSimilar({ api, userId }: ApiContext, itemId: string, limit = 16): Promise<MediaItem[]> {
  const { data } = await getLibraryApi(api).getSimilarItems({ itemId, userId, limit, fields: CARD_FIELDS });
  return (data.Items ?? []).map(mapItem).filter((item) => item.type === 'Movie' || item.type === 'Series');
}

/** Everything in the libraries that a person worked on, newest first. */
export async function getPersonItems({ api, userId }: ApiContext, personId: string, limit = 100): Promise<MediaItem[]> {
  const { data } = await getLibraryApi(api).getItems({
    userId,
    recursive: true,
    personIds: [personId],
    includeItemTypes: ['Movie', 'Series'],
    sortBy: ['PremiereDate', 'SortName'],
    sortOrder: ['Descending'],
    limit,
    fields: CARD_FIELDS,
    enableTotalRecordCount: false,
    ...images(),
  });
  return (data.Items ?? []).map(mapItem);
}

/** One movie or show picked at random from a library, or null when it is empty. */
export async function getRandomItem({ api, userId }: ApiContext, library: Pick<Library, 'id' | 'kind'>): Promise<MediaItem | null> {
  const { data } = await getLibraryApi(api).getItems({
    userId,
    parentId: library.id,
    recursive: true,
    includeItemTypes: [itemKindFor(library.kind)],
    sortBy: ['Random'],
    limit: 1,
    fields: CARD_FIELDS,
    enableTotalRecordCount: false,
    ...images(),
  });
  const first = data.Items?.[0];
  return first ? mapItem(first) : null;
}

/**
 * What the home screen leads with: something to resume, else the next
 * episode, else the newest addition that has wide artwork.
 */
export function pickFeatured(
  resume: readonly MediaItem[],
  nextUp: readonly MediaItem[],
  latest: readonly MediaItem[],
): MediaItem | null {
  const withArt = (items: readonly MediaItem[]) => items.find((item) => item.backdrop !== null);
  return withArt(resume) ?? withArt(nextUp) ?? withArt(latest) ?? null;
}

export type SegmentKind = 'intro' | 'recap' | 'credits' | 'preview' | 'commercial';

/** A stretch of a video the viewer may want to jump over. */
export interface SkipSegment {
  kind: SegmentKind;
  startSeconds: number;
  endSeconds: number;
}

const SEGMENT_KINDS: Record<string, SegmentKind> = {
  Intro: 'intro',
  Recap: 'recap',
  Outro: 'credits',
  Preview: 'preview',
  Commercial: 'commercial',
};

export const SEGMENT_LABELS: Record<SegmentKind, string> = {
  intro: 'Skip intro',
  recap: 'Skip recap',
  credits: 'Skip credits',
  preview: 'Skip preview',
  commercial: 'Skip ad',
};

interface SegmentDtoLike {
  Type?: string;
  StartTicks?: number;
  EndTicks?: number;
}

export function mapSegments(dtos: readonly SegmentDtoLike[] | null | undefined): SkipSegment[] {
  const segments: SkipSegment[] = [];
  for (const dto of dtos ?? []) {
    const kind = SEGMENT_KINDS[dto.Type ?? ''];
    const start = (dto.StartTicks ?? 0) / TICKS_PER_SECOND;
    const end = (dto.EndTicks ?? 0) / TICKS_PER_SECOND;
    // Too short to be worth a button.
    if (kind && end - start >= 3) segments.push({ kind, startSeconds: start, endSeconds: end });
  }
  return segments.sort((a, b) => a.startSeconds - b.startSeconds);
}

/**
 * Intro, recap and credits markers for a video. Servers only have these when
 * a plugin has analysed the file, and older servers lack the endpoint, so any
 * failure simply means "nothing to skip".
 */
export async function getSkipSegments({ api }: ApiContext, itemId: string): Promise<SkipSegment[]> {
  try {
    const { data } = await getMediaSegmentApi(api).getItemSegments({ itemId });
    return mapSegments(data.Items);
  } catch {
    return [];
  }
}

/** The segment playing at `seconds`, unless it is about to end anyway. */
export function activeSegment(segments: readonly SkipSegment[], seconds: number): SkipSegment | null {
  return segments.find((s) => seconds >= s.startSeconds && seconds < s.endSeconds - 1) ?? null;
}
