import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models';

export type MediaItemType = 'Movie' | 'Series' | 'Season' | 'Episode' | 'BoxSet' | 'Folder' | 'Other';

/** Reference to one image on the server; turn it into a URL with `imageUrl`. */
export interface ImageRef {
  itemId: string;
  type: 'Primary' | 'Backdrop' | 'Thumb';
  tag: string;
}

/** The subset of a Jellyfin item the UI needs, with nulls instead of missing fields. */
export interface MediaItem {
  id: string;
  name: string;
  type: MediaItemType;
  year: number | null;
  runtimeMinutes: number | null;
  overview: string | null;
  communityRating: number | null;
  officialRating: string | null;
  genres: string[];
  /** Episodes and seasons only. */
  seriesId: string | null;
  seriesName: string | null;
  seasonId: string | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  /** Series and seasons: episodes not yet watched. */
  unplayedCount: number | null;
  played: boolean;
  favorite: boolean;
  /** 0-100, only when partly watched. */
  progressPercent: number | null;
  /** Resume point in ticks (10,000 ticks = 1 ms); 0 when none. */
  positionTicks: number;
  /** Portrait artwork (poster), falling back to the series poster for episodes. */
  poster: ImageRef | null;
  /** Landscape artwork: episode still, thumb or backdrop. */
  landscape: ImageRef | null;
  backdrop: ImageRef | null;
}

const KNOWN_TYPES: readonly MediaItemType[] = ['Movie', 'Series', 'Season', 'Episode', 'BoxSet', 'Folder'];

function mapType(type: string | undefined): MediaItemType {
  if (type === 'CollectionFolder' || type === 'UserView') return 'Folder';
  return (KNOWN_TYPES as readonly string[]).includes(type ?? '') ? (type as MediaItemType) : 'Other';
}

export const TICKS_PER_MINUTE = 600_000_000;

function ref(itemId: string | null | undefined, type: ImageRef['type'], tag: string | null | undefined): ImageRef | null {
  return itemId && tag ? { itemId, type, tag } : null;
}

export function mapItem(dto: BaseItemDto): MediaItem {
  const id = dto.Id ?? '';
  const type = mapType(dto.Type);
  const userData = dto.UserData;
  const tags = dto.ImageTags ?? {};

  const ownPrimary = ref(id, 'Primary', tags.Primary);
  const ownThumb = ref(id, 'Thumb', tags.Thumb);
  const ownBackdrop = ref(id, 'Backdrop', dto.BackdropImageTags?.[0]);
  const parentBackdrop = ref(dto.ParentBackdropItemId, 'Backdrop', dto.ParentBackdropImageTags?.[0]);
  const parentThumb = ref(dto.ParentThumbItemId, 'Thumb', dto.ParentThumbImageTag);
  const seriesPrimary = ref(dto.SeriesId, 'Primary', dto.SeriesPrimaryImageTag);
  const backdrop = ownBackdrop ?? parentBackdrop;

  const percent = userData?.PlayedPercentage;
  const runtimeTicks = dto.RunTimeTicks;

  return {
    id,
    name: dto.Name ?? '',
    type,
    year: dto.ProductionYear ?? null,
    runtimeMinutes: runtimeTicks ? Math.max(1, Math.round(runtimeTicks / TICKS_PER_MINUTE)) : null,
    overview: dto.Overview ?? null,
    communityRating: dto.CommunityRating ?? null,
    officialRating: dto.OfficialRating ?? null,
    genres: dto.Genres ?? [],
    seriesId: dto.SeriesId ?? null,
    seriesName: dto.SeriesName ?? null,
    seasonId: dto.SeasonId ?? null,
    seasonNumber: type === 'Episode' ? (dto.ParentIndexNumber ?? null) : type === 'Season' ? (dto.IndexNumber ?? null) : null,
    episodeNumber: type === 'Episode' ? (dto.IndexNumber ?? null) : null,
    unplayedCount: userData?.UnplayedItemCount ?? null,
    played: userData?.Played === true,
    favorite: userData?.IsFavorite === true,
    progressPercent:
      typeof percent === 'number' && percent > 0 && percent < 100 ? Math.round(percent) : null,
    positionTicks: userData?.PlaybackPositionTicks ?? 0,
    // An episode's own Primary image is a 16:9 still, not a poster.
    poster: type === 'Episode' ? (seriesPrimary ?? null) : (ownPrimary ?? seriesPrimary),
    landscape:
      type === 'Episode'
        ? (ownPrimary ?? parentThumb ?? backdrop)
        : (ownThumb ?? backdrop ?? parentThumb),
    backdrop,
  };
}

/** "S2:E5" for an episode, or null when the numbers are unknown. */
export function episodeLabel(item: Pick<MediaItem, 'seasonNumber' | 'episodeNumber'>): string | null {
  if (item.episodeNumber === null) return null;
  return item.seasonNumber === null ? `E${item.episodeNumber}` : `S${item.seasonNumber}:E${item.episodeNumber}`;
}

/** "1h 42m", "45m". */
export function formatRuntime(minutes: number | null): string | null {
  if (minutes === null || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}
