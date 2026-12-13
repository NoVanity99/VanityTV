import type { BaseItemDto, UserItemDataDto } from '@jellyfin/sdk/lib/generated-client/models';
import { mapMediaInfo, type MediaInfo } from './mediaInfo';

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
  /** Series only: year the show ended, when it has. */
  endYear: number | null;
  /** ISO date of first release / air date. */
  premiereDate: string | null;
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
  /** Cast and crew, in billing order. Only filled in on detail requests. */
  people: Person[];
  /** A one-line hook ("Why are they here?"). Detail requests only. */
  tagline: string | null;
  studios: string[];
  /** 0-100 critic score, when the server has one. */
  criticRating: number | null;
  /** Series only: still airing? null when unknown. */
  continuing: boolean | null;
  /** Series and seasons: how many episodes or seasons are inside. */
  childCount: number | null;
  /** Picture, sound and file facts. Detail requests only. */
  media: MediaInfo | null;
}

export interface Person {
  id: string;
  name: string;
  /** Character played, or the job ("Director"). */
  role: string | null;
  imageTag: string | null;
  kind: 'cast' | 'director' | 'writer' | 'crew';
}

const KNOWN_TYPES: readonly MediaItemType[] = ['Movie', 'Series', 'Season', 'Episode', 'BoxSet', 'Folder'];

function mapType(type: string | undefined): MediaItemType {
  if (type === 'CollectionFolder' || type === 'UserView') return 'Folder';
  return (KNOWN_TYPES as readonly string[]).includes(type ?? '') ? (type as MediaItemType) : 'Other';
}

export const TICKS_PER_SECOND = 10_000_000;
export const TICKS_PER_MINUTE = 600_000_000;

/** The per-user part of an item: what changes when you watch, mark or favorite it. */
export type UserState = Pick<MediaItem, 'played' | 'favorite' | 'progressPercent' | 'positionTicks' | 'unplayedCount'>;

export function mapUserState(userData: UserItemDataDto | null | undefined): UserState {
  const percent = userData?.PlayedPercentage;
  return {
    unplayedCount: userData?.UnplayedItemCount ?? null,
    played: userData?.Played === true,
    favorite: userData?.IsFavorite === true,
    progressPercent: typeof percent === 'number' && percent > 0 && percent < 100 ? Math.round(percent) : null,
    positionTicks: userData?.PlaybackPositionTicks ?? 0,
  };
}

function ref(itemId: string | null | undefined, type: ImageRef['type'], tag: string | null | undefined): ImageRef | null {
  return itemId && tag ? { itemId, type, tag } : null;
}

const MAX_PEOPLE = 20;

function mapPeople(people: BaseItemDto['People']): Person[] {
  const seen = new Set<string>();
  const result: Person[] = [];
  for (const person of people ?? []) {
    if (!person.Id || !person.Name || seen.has(person.Id)) continue;
    seen.add(person.Id);
    const job = person.Type && person.Type !== 'Actor' && person.Type !== 'GuestStar' ? person.Type : null;
    const kind = !job ? 'cast' : job === 'Director' ? 'director' : job === 'Writer' ? 'writer' : 'crew';
    result.push({ id: person.Id, name: person.Name, role: person.Role || job, imageTag: person.PrimaryImageTag ?? null, kind });
    if (result.length === MAX_PEOPLE) break;
  }
  return result;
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

  const runtimeTicks = dto.RunTimeTicks;

  return {
    id,
    name: dto.Name ?? '',
    type,
    year: dto.ProductionYear ?? null,
    endYear: type === 'Series' && dto.EndDate ? parseInt(dto.EndDate.slice(0, 4), 10) || null : null,
    premiereDate: dto.PremiereDate ?? null,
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
    ...mapUserState(userData),
    // An episode's own Primary image is a 16:9 still, not a poster.
    poster: type === 'Episode' ? (seriesPrimary ?? null) : (ownPrimary ?? seriesPrimary),
    landscape:
      type === 'Episode'
        ? (ownPrimary ?? parentThumb ?? backdrop)
        : (ownThumb ?? backdrop ?? parentThumb),
    backdrop,
    people: mapPeople(dto.People),
    tagline: dto.Taglines?.[0] || null,
    studios: (dto.Studios ?? []).map((studio) => studio.Name ?? '').filter(Boolean).slice(0, 3),
    criticRating: dto.CriticRating ?? null,
    continuing: type === 'Series' && dto.Status ? dto.Status === 'Continuing' : null,
    childCount: dto.ChildCount ?? null,
    media: mapMediaInfo(dto.MediaSources),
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

/** A position as a clock time: "46:40", "1:02:10". */
export function formatPosition(ticks: number): string {
  const total = Math.max(0, Math.floor(ticks / TICKS_PER_SECOND));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** "2016", "2011 – 2019", "2022 – Present". */
export function yearLabel(item: Pick<MediaItem, 'type' | 'year' | 'endYear'>, seriesEnded = true): string | null {
  if (item.year === null) return null;
  if (item.type !== 'Series') return String(item.year);
  if (item.endYear === null) return seriesEnded ? String(item.year) : `${item.year} – Present`;
  return item.endYear === item.year ? String(item.year) : `${item.year} – ${item.endYear}`;
}

/** Names of the people with one job, for "Directed by ..." lines. */
export function crewNames(people: readonly Person[], kind: Person['kind']): string[] {
  return people.filter((person) => person.kind === kind).map((person) => person.name);
}
