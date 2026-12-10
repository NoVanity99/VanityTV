import { useState } from 'react';
import { episodeLabel, imageUrl, personImageUrl, type ImageRef, type MediaItem, type Person } from '@vanitytv/core';
import { client } from '../app/client';
import { buildPath, href } from '../app/router';

export function Artwork({ image, width, alt }: { image: ImageRef | null; width: number; alt: string }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (!image || failed) {
    return (
      <div className="card-fallback" aria-hidden="true">
        {alt.slice(0, 1).toUpperCase()}
      </div>
    );
  }
  return (
    <img
      src={imageUrl(client.api.basePath, image, { width })}
      alt=""
      className={loaded ? 'art-loaded' : undefined}
      loading="lazy"
      decoding="async"
      // Already-cached images can finish before React attaches onLoad.
      ref={(img) => {
        if (img && img.complete && img.naturalWidth > 0 && !loaded) setLoaded(true);
      }}
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
    />
  );
}

function Badges({ item }: { item: MediaItem }) {
  if (item.played) {
    return (
      <span className="badge" aria-label="Watched">
        ✓
      </span>
    );
  }
  if (item.unplayedCount && item.unplayedCount > 0) {
    return (
      <span className="badge" aria-label={`${item.unplayedCount} unwatched`}>
        {item.unplayedCount > 99 ? '99+' : item.unplayedCount}
      </span>
    );
  }
  return null;
}

interface CardProps {
  item: MediaItem;
  autoFocus?: boolean;
}

/** Portrait card for movies and series. */
export function PosterCard({ item, autoFocus }: CardProps) {
  return (
    <a className="card card-poster" href={href(`/item/${item.id}`)} data-autofocus={autoFocus || undefined}>
      <div className="card-art">
        <Artwork image={item.poster} width={400} alt={item.name} />
        <Badges item={item} />
        {item.progressPercent !== null ? <Progress percent={item.progressPercent} /> : null}
      </div>
      <div className="card-title">{item.name}</div>
      {item.year ? <div className="card-sub">{item.year}</div> : null}
    </a>
  );
}

/** Landscape card for things to resume or watch next. */
export function LandscapeCard({ item, autoFocus }: CardProps) {
  const isEpisode = item.type === 'Episode';
  const label = episodeLabel(item);
  return (
    <a className="card card-landscape" href={href(`/item/${item.id}`)} data-autofocus={autoFocus || undefined}>
      <div className="card-art">
        <Artwork image={item.landscape} width={640} alt={item.seriesName ?? item.name} />
        {item.progressPercent !== null ? <Progress percent={item.progressPercent} /> : null}
      </div>
      <div className="card-title">{isEpisode ? (item.seriesName ?? item.name) : item.name}</div>
      <div className="card-sub">{isEpisode ? [label, item.name].filter(Boolean).join(' · ') : item.year}</div>
    </a>
  );
}

function Progress({ percent }: { percent: number }) {
  return (
    <div className="progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Watched">
      <div style={{ width: `${percent}%` }} />
    </div>
  );
}

/** Round portrait of a cast or crew member; opens what else they are in. */
export function PersonCard({ person }: { person: Person }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : personImageUrl(client.api.basePath, person, 240);
  return (
    <a className="card card-person" href={href(buildPath(`/person/${person.id}`, { name: person.name }))}>
      <div className="card-art">
        {src ? (
          <img src={src} alt="" className="art-loaded" loading="lazy" decoding="async" onError={() => setFailed(true)} />
        ) : (
          <div className="card-fallback" aria-hidden="true">
            {person.name.slice(0, 1).toUpperCase()}
          </div>
        )}
      </div>
      <div className="card-title">{person.name}</div>
      {person.role ? <div className="card-sub">{person.role}</div> : null}
    </a>
  );
}
