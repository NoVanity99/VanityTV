import { useEffect, useState, type ReactNode } from 'react';
import { useTitle } from '../app/useTitle';
import {
  episodeLabel,
  formatPosition,
  formatRuntime,
  getEpisodes,
  getItem,
  getNextEpisode,
  getSeasons,
  getSimilar,
  imageUrl,
  pickSeason,
  setFavorite,
  setPlayed,
  yearLabel,
  type MediaItem,
  type UserState,
} from '@vanitytv/core';
import { client } from '../app/client';
import { describeError, type ErrorText } from '../app/errorText';
import { buildPath, href, navigate, useRoute } from '../app/router';
import { useFocusContent } from '../app/Shell';
import { useAsync } from '../app/useAsync';
import { Button } from '../components/Button';
import { DownloadButton } from '../components/DownloadButton';
import { Artwork, PersonCard, PosterCard } from '../components/Card';
import { Row } from '../components/Row';
import { ErrorNotice } from '../components/ErrorNotice';
import { EmptyState, ErrorState, Loading } from '../components/States';

export function ItemScreen({ itemId }: { itemId: string }) {
  const state = useAsync(() => getItem(client.context, itemId), `item:${itemId}`);
  if (state.status === 'loading') return <Loading />;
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
  const meta = [
    isEpisode ? episodeLabel(item) : null,
    isEpisode && item.premiereDate ? formatDate(item.premiereDate) : yearLabel(item),
    formatRuntime(item.runtimeMinutes),
    item.officialRating,
    item.communityRating ? `★ ${item.communityRating.toFixed(1)}` : null,
  ].filter(Boolean);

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
          {meta.length > 0 ? <p className="detail-meta">{meta.join('  ·  ')}</p> : null}
          {item.genres.length > 0 ? <p className="muted">{item.genres.join(', ')}</p> : null}
          <Actions
            item={item}
            playTarget={playTarget}
            playPending={isSeries && next.status === 'loading'}
            onChange={(user) => {
              setItem((current) => ({ ...current, ...user }));
              setVersion((v) => v + 1);
            }}
          />
          {item.overview ? <p className="detail-overview">{item.overview}</p> : null}
        </div>
      </div>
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

function formatDate(iso: string): string | null {
  const date = new Date(iso);
  if (isNaN(date.getTime())) return null;
  try {
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return iso.slice(0, 10);
  }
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
            <div className="card-sub">{formatRuntime(episode.runtimeMinutes)}</div>
            {episode.overview ? <p className="episode-overview">{episode.overview}</p> : null}
          </div>
        </a>
      ))}
    </div>
  );
}
