import { useEffect, useState, type ReactNode } from 'react';
import { useTitle } from '../app/useTitle';
import {
  crewNames,
  episodeLabel,
  formatBytes,
  formatPosition,
  formatRuntime,
  getEpisodeNeighbors,
  getEpisodes,
  getItem,
  getNextEpisode,
  getSeasons,
  getSimilar,
  imageUrl,
  mediaBadges,
  pickSeason,
  remainingMinutes,
  setFavorite,
  setPlayed,
  yearLabel,
  type MediaItem,
  type UserState,
} from '@vanitytv/core';
import { client } from '../app/client';
import { describeError, type ErrorText } from '../app/errorText';
import { buildPath, href, navigate, useRoute } from '../app/router';
import { useFocusContent, useLibraries } from '../app/Shell';
import { clockAfter, formatDate } from '../app/time';
import { useAsync } from '../app/useAsync';
import { Button } from '../components/Button';
import { DownloadButton } from '../components/DownloadButton';
import { Artwork, PersonCard, PosterCard } from '../components/Card';
import { Row } from '../components/Row';
import { ErrorNotice } from '../components/ErrorNotice';
import { DetailSkeleton, EmptyState, ErrorState, Loading } from '../components/States';

export function ItemScreen({ itemId }: { itemId: string }) {
  const state = useAsync(() => getItem(client.context, itemId), `item:${itemId}`);
  if (state.status === 'loading') return <DetailSkeleton />;
  if (state.status === 'error') return <ErrorState error={state.error} onRetry={state.reload} />;
  return <ItemDetail initial={state.data} />;
}

function ItemDetail({ initial }: { initial: MediaItem }) {
  const [item, setItem] = useState(initial);
  // After coming Back (for example from the player) the page first shows what
  // it had, then fresh data arrives: take it, so the resume point is current.
  useEffect(() => setItem(initial), [initial]);
  // Bumped when watched state changes, so season and episode lists refetch.
  const [version, setVersion] = useState(0);
  const isSeries = item.type === 'Series';
  useTitle(item.type === 'Episode' && item.seriesName ? `${item.seriesName}: ${item.name}` : item.name);

  // A season has no page of its own: show its series with that season open.
  const seasonRedirect = item.type === 'Season' && item.seriesId ? item.seriesId : null;
  useEffect(() => {
    if (seasonRedirect) navigate(buildPath(`/item/${seasonRedirect}`, { season: item.id }), { replace: true });
  }, [seasonRedirect, item.id]);

  const next = useAsync(
    () => (isSeries ? getNextEpisode(client.context, item.id) : Promise.resolve(null)),
    `next:${item.id}:${version}`,
  );
  useFocusContent(next.status !== 'loading');

  if (seasonRedirect) return <Loading />;
  if (item.type !== 'Movie' && item.type !== 'Series' && item.type !== 'Episode') {
    return (
      <EmptyState title={item.name || 'Unsupported item'}>
        <p className="muted">VanityTV shows movies and TV shows. This item is something else.</p>
        <Button onClick={() => window.history.back()} data-autofocus>
          Back
        </Button>
      </EmptyState>
    );
  }

  const isEpisode = item.type === 'Episode';
  const left = isSeries ? null : remainingMinutes(item.runtimeMinutes, item.positionTicks);
  const seasons = isSeries && item.childCount ? `${item.childCount} ${item.childCount === 1 ? 'season' : 'seasons'}` : null;
  const meta = [
    isEpisode ? episodeLabel(item) : null,
    isEpisode && item.premiereDate ? formatDate(item.premiereDate) : yearLabel(item, item.continuing !== true),
    seasons,
    formatRuntime(item.runtimeMinutes),
    item.officialRating,
    item.communityRating ? `★ ${item.communityRating.toFixed(1)}` : null,
    item.criticRating !== null ? `${Math.round(item.criticRating)}% critics` : null,
    left !== null && left > 0 ? `Ends at ${clockAfter(left)}` : null,
  ].filter(Boolean);
  const badges = mediaBadges(item.media);

  const playTarget = isSeries ? (next.data ?? null) : item;

  return (
    <article className="detail">
      {item.backdrop ? (
        <div className="detail-backdrop" aria-hidden="true">
          <img src={imageUrl(client.api.basePath, item.backdrop, { width: 1280, quality: 80 })} alt="" />
        </div>
      ) : null}
      <div className="detail-main">
        <div className={`detail-art ${isEpisode ? 'card-landscape' : 'card-poster'}`}>
          <div className="card-art">
            <Artwork image={isEpisode ? item.landscape : item.poster} width={isEpisode ? 640 : 500} alt={item.name} />
          </div>
        </div>
        <div className="detail-info">
          {isEpisode && item.seriesId ? (
            <a className="detail-series" href={href(`/item/${item.seriesId}`)}>
              {item.seriesName}
            </a>
          ) : null}
          <h1>{item.name}</h1>
          {item.tagline ? <p className="detail-tagline">{item.tagline}</p> : null}
          {meta.length > 0 ? <p className="detail-meta">{meta.join('  ·  ')}</p> : null}
          {badges.length > 0 ? (
            <ul className="chips" aria-label="Quality">
              {badges.map((badge) => (
                <li key={badge} className="chip chip-outline">
                  {badge}
                </li>
              ))}
            </ul>
          ) : null}
          <Actions
            item={item}
            playTarget={playTarget}
            playPending={isSeries && next.status === 'loading'}
            onChange={(user) => {
              setItem((current) => ({ ...current, ...user }));
              setVersion((v) => v + 1);
            }}
          />
          {item.progressPercent !== null && left !== null ? (
            <div className="detail-progress">
              <div className="progress">
                <div style={{ width: `${item.progressPercent}%` }} />
              </div>
              <span className="muted">{formatRuntime(left)} left</span>
            </div>
          ) : null}
          {item.overview ? <Overview text={item.overview} /> : null}
          <Genres item={item} />
          {isEpisode ? <Neighbors episode={item} /> : null}
        </div>
      </div>
      <Facts item={item} />
      {isSeries ? <Seasons series={item} nextEpisode={next.data ?? null} version={version} /> : null}
      {item.people.length > 0 ? (
        <Row title={isEpisode ? 'Cast' : 'Cast & crew'}>
          {item.people.map((person) => (
            <PersonCard key={person.id} person={person} />
          ))}
        </Row>
      ) : null}
      {isEpisode ? null : <Similar itemId={item.id} />}
    </article>
  );
}

function Similar({ itemId }: { itemId: string }) {
  const similar = useAsync(() => getSimilar(client.context, itemId), `similar:${itemId}`);
  // Extra, not essential: stay out of the way while loading or on failure.
  if (similar.status !== 'ready' || similar.data.length === 0) return null;
  return (
    <Row title="More like this">
      {similar.data.map((item) => (
        <PosterCard key={item.id} item={item} />
      ))}
    </Row>
  );
}

const LONG_OVERVIEW = 320;

/** The description, folded to a few lines when it is long. */
function Overview({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > LONG_OVERVIEW;
  return (
    <div className="detail-overview-wrap">
      <p className={`detail-overview${long && !open ? ' detail-overview-clamped' : ''}`}>{text}</p>
      {long ? (
        <button type="button" className="link-button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Read more'}
        </button>
      ) : null}
    </div>
  );
}

/** Genres as chips; each opens the matching library filtered to that genre. */
function Genres({ item }: { item: MediaItem }) {
  const kind = item.type === 'Movie' ? 'movies' : 'tvshows';
  const library = useLibraries().find((l) => l.kind === kind);
  if (item.genres.length === 0) return null;
  return (
    <ul className="chips" aria-label="Genres">
      {item.genres.map((genre) => (
        <li key={genre}>
          {library ? (
            <a className="chip" href={href(buildPath(`/library/${library.id}`, { genre }))}>
              {genre}
            </a>
          ) : (
            <span className="chip">{genre}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Links to the episodes before and after this one. */
function Neighbors({ episode }: { episode: MediaItem }) {
  const around = useAsync(() => getEpisodeNeighbors(client.context, episode), `neighbors:${episode.id}`);
  if (around.status !== 'ready' || (!around.data.previous && !around.data.next)) return null;
  const link = (target: MediaItem | null, label: string) =>
    target ? (
      <a className="neighbor" href={href(`/item/${target.id}`)}>
        <span className="neighbor-label">{label}</span>
        <span className="neighbor-title">{[episodeLabel(target), target.name].filter(Boolean).join(' · ')}</span>
      </a>
    ) : null;
  return (
    <nav className="neighbors" aria-label="Other episodes">
      {link(around.data.previous, '‹ Previous episode')}
      {link(around.data.next, 'Next episode ›')}
    </nav>
  );
}

/** The fine print: who made it and what the file holds. */
function Facts({ item }: { item: MediaItem }) {
  const media = item.media;
  const video = media ? [media.resolution, media.hdr, media.videoCodec].filter(Boolean).join(' · ') : '';
  const file = media ? [media.sizeBytes ? formatBytes(media.sizeBytes) : null, media.container].filter(Boolean).join(' · ') : '';
  const sound = media ? [media.audio, media.audioLanguages.join(', ')].filter(Boolean).join(' — ') : '';
  const rows: Array<[string, string]> = [
    ['Directed by', crewNames(item.people, 'director').slice(0, 3).join(', ')],
    ['Written by', crewNames(item.people, 'writer').slice(0, 3).join(', ')],
    [item.studios.length === 1 ? 'Studio' : 'Studios', item.studios.join(', ')],
    ['Released', item.type !== 'Episode' && item.premiereDate ? (formatDate(item.premiereDate) ?? '') : ''],
    ['Status', item.continuing === null ? '' : item.continuing ? 'Still airing' : 'Ended'],
    ['Video', video],
    ['Audio', sound],
    ['Subtitles', media ? media.subtitleLanguages.join(', ') : ''],
    ['File', file],
  ];
  const shown = rows.filter((row) => row[1]);
  if (shown.length === 0) return null;
  return (
    <section className="facts" aria-label="Details">
      <h2 className="row-title">Details</h2>
      <dl className="facts-list">
        {shown.map(([label, value]) => (
          <div key={label} className="fact">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Actions({
  item,
  playTarget,
  playPending,
  onChange,
}: {
  item: MediaItem;
  playTarget: MediaItem | null;
  playPending: boolean;
  onChange: (user: UserState) => void;
}) {
  const [busy, setBusy] = useState<'played' | 'favorite' | null>(null);
  const [error, setError] = useState<ErrorText | null>(null);

  async function run(kind: 'played' | 'favorite', action: () => Promise<UserState>) {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      onChange(await action());
    } catch (e) {
      setError(describeError(e));
    }
    setBusy(null);
  }

  let play: ReactNode = null;
  if (playTarget) {
    const resuming = playTarget.positionTicks > 0;
    const which = item.type === 'Series' ? ` ${episodeLabel(playTarget) ?? playTarget.name}` : '';
    play = (
      <>
        <a className="btn btn-primary" href={href(`/play/${playTarget.id}`)} data-autofocus>
          ▶&nbsp; {resuming ? `Resume${which} from ${formatPosition(playTarget.positionTicks)}` : `Play${which}`}
        </a>
        {resuming ? (
          <a className="btn btn-secondary" href={href(buildPath(`/play/${playTarget.id}`, { start: '0' }))}>
            Play from start
          </a>
        ) : null}
      </>
    );
  }

  return (
    <>
      <div className="actions detail-actions">
        {play}
        <Button
          busy={busy === 'played'}
          aria-pressed={item.played}
          data-autofocus={!playTarget && !playPending ? true : undefined}
          onClick={() => void run('played', () => setPlayed(client.context, item.id, !item.played))}
        >
          {item.played ? '✓ Watched' : 'Mark watched'}
        </Button>
        <Button
          busy={busy === 'favorite'}
          aria-pressed={item.favorite}
          onClick={() => void run('favorite', () => setFavorite(client.context, item.id, !item.favorite))}
        >
          {item.favorite ? '♥ Favorite' : '♡ Favorite'}
        </Button>
        <DownloadButton item={item} />
      </div>
      <ErrorNotice error={error} />
    </>
  );
}

function Seasons({ series, nextEpisode, version }: { series: MediaItem; nextEpisode: MediaItem | null; version: number }) {
  const route = useRoute();
  const seasons = useAsync(() => getSeasons(client.context, series.id), `seasons:${series.id}:${version}`);

  if (seasons.status === 'loading') return <Loading />;
  if (seasons.status === 'error') return <ErrorState error={seasons.error} onRetry={seasons.reload} compact />;
  if (seasons.data.length === 0) {
    return (
      <EmptyState title="No episodes yet">
        <p className="muted">This show has no seasons on the server.</p>
      </EmptyState>
    );
  }

  const selected =
    seasons.data.find((s) => s.id === route.query.season) ?? pickSeason(seasons.data, nextEpisode) ?? (seasons.data[0] as MediaItem);

  return (
    <section className="seasons" aria-label="Episodes">
      <div className="season-tabs" role="tablist" aria-label="Seasons">
        {seasons.data.map((season) => (
          <button
            key={season.id}
            type="button"
            role="tab"
            aria-selected={season.id === selected.id}
            className="season-tab"
            onClick={() => navigate(buildPath(`/item/${series.id}`, { season: season.id }), { replace: true })}
          >
            {season.name}
            {season.unplayedCount ? <span className="season-count">{season.unplayedCount}</span> : null}
          </button>
        ))}
      </div>
      <Episodes key={selected.id} seriesId={series.id} seasonId={selected.id} version={version} />
    </section>
  );
}

function Episodes({ seriesId, seasonId, version }: { seriesId: string; seasonId: string; version: number }) {
  const episodes = useAsync(() => getEpisodes(client.context, seriesId, seasonId), `episodes:${seasonId}:${version}`);
  if (episodes.status === 'loading') return <Loading />;
  if (episodes.status === 'error') return <ErrorState error={episodes.error} onRetry={episodes.reload} compact />;
  if (episodes.data.length === 0) return <p className="muted">This season has no episodes on the server.</p>;

  return (
    <div className="episodes" role="tabpanel">
      {episodes.data.map((episode) => (
        <a key={episode.id} className="episode" href={href(`/item/${episode.id}`)}>
          <div className="episode-art card-landscape">
            <div className="card-art">
              <Artwork image={episode.landscape} width={480} alt={episode.name} />
              {episode.played ? (
                <span className="badge" aria-label="Watched">
                  ✓
                </span>
              ) : null}
              {episode.progressPercent !== null ? (
                <div className="progress">
                  <div style={{ width: `${episode.progressPercent}%` }} />
                </div>
              ) : null}
            </div>
          </div>
          <div className="episode-info">
            <div className="episode-title">
              {episode.episodeNumber !== null ? `${episode.episodeNumber}. ` : ''}
              {episode.name}
            </div>
            <div className="card-sub">
              {[formatRuntime(episode.runtimeMinutes), episode.premiereDate ? formatDate(episode.premiereDate) : null].filter(Boolean).join('  ·  ')}
            </div>
            {episode.overview ? <p className="episode-overview">{episode.overview}</p> : null}
          </div>
        </a>
      ))}
    </div>
  );
}
