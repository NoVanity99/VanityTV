import { episodeLabel, formatPosition, formatRuntime, imageUrl, type MediaItem } from '@vanitytv/core';
import { client } from '../app/client';
import { href } from '../app/router';

/** The banner at the top of Home: one title with its artwork and a Play button. */
export function Hero({ item }: { item: MediaItem }) {
  const isEpisode = item.type === 'Episode';
  const title = isEpisode ? (item.seriesName ?? item.name) : item.name;
  const resuming = item.positionTicks > 0;
  const meta = [
    isEpisode ? [episodeLabel(item), item.name].filter(Boolean).join(' · ') : item.year,
    formatRuntime(item.runtimeMinutes),
    item.officialRating,
    item.communityRating ? `★ ${item.communityRating.toFixed(1)}` : null,
  ].filter(Boolean);
  // Series are browsed, not played directly.
  const playable = item.type === 'Movie' || isEpisode;

  return (
    <section className="hero" aria-label="Featured" data-scroll-top>
      {item.backdrop ? (
        <div className="hero-backdrop" aria-hidden="true">
          <img src={imageUrl(client.api.basePath, item.backdrop, { width: 1920, quality: 80 })} alt="" />
        </div>
      ) : null}
      <div className="hero-body">
        <p className="hero-kicker">{resuming ? 'Continue watching' : isEpisode ? 'Next up' : 'New on VanityTV'}</p>
        <h2 className="hero-title">{title}</h2>
        {meta.length > 0 ? <p className="detail-meta">{meta.join('  ·  ')}</p> : null}
        {item.genres.length > 0 ? <p className="hero-genres">{item.genres.slice(0, 3).join('  ·  ')}</p> : null}
        {item.overview ? <p className="hero-overview">{item.overview}</p> : null}
        {resuming && item.progressPercent !== null ? (
          <div className="progress hero-progress">
            <div style={{ width: `${item.progressPercent}%` }} />
          </div>
        ) : null}
        <div className="actions">
          {playable ? (
            <a className="btn btn-primary" href={href(`/play/${item.id}`)} data-autofocus>
              ▶&nbsp; {resuming ? `Resume from ${formatPosition(item.positionTicks)}` : 'Play'}
            </a>
          ) : null}
          <a className="btn btn-secondary" href={href(`/item/${item.id}`)} data-autofocus={playable ? undefined : true}>
            More info
          </a>
        </div>
      </div>
    </section>
  );
}
