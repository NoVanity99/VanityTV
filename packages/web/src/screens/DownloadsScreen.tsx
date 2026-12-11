import { useState } from 'react';
import { downloadFraction, episodeLabel, formatBytes, formatRuntime, type DownloadRecord } from '@vanitytv/core';
import { href } from '../app/router';
import { useTitle } from '../app/useTitle';
import { Button } from '../components/Button';
import { EmptyState } from '../components/States';
import { useInitialFocus } from '../focus/hooks';
import { downloads, useDownloads } from '../platform/downloads';

function order(a: DownloadRecord, b: DownloadRecord): number {
  const title = (r: DownloadRecord) => (r.item.seriesName ?? r.item.name).toLowerCase();
  if (title(a) !== title(b)) return title(a) < title(b) ? -1 : 1;
  const position = (r: DownloadRecord) => (r.item.seasonNumber ?? 0) * 10000 + (r.item.episodeNumber ?? 0);
  return position(a) - position(b);
}

function statusText(record: DownloadRecord): string {
  const fraction = downloadFraction(record);
  switch (record.status) {
    case 'queued':
      return 'Waiting';
    case 'downloading':
      return `Downloading${fraction === null ? '' : ` ${Math.round(fraction * 100)}%`} · ${formatBytes(record.receivedBytes)}`;
    case 'failed':
      return record.error ?? 'The download failed.';
    case 'done':
      return [formatBytes(record.receivedBytes), formatRuntime(record.item.runtimeMinutes)].filter(Boolean).join(' · ');
  }
}

function Poster({ record }: { record: DownloadRecord }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : (downloads?.posterUrl(record) ?? null);
  const name = record.item.seriesName ?? record.item.name;
  return (
    <div className="download-art">
      {src ? (
        <img src={src} alt="" onError={() => setFailed(true)} />
      ) : (
        <div className="card-fallback" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </div>
      )}
    </div>
  );
}

function DownloadRow({ record, first }: { record: DownloadRecord; first: boolean }) {
  const { item } = record;
  const isEpisode = item.type === 'Episode';
  const fraction = downloadFraction(record);
  const active = record.status === 'queued' || record.status === 'downloading';
  return (
    <li className="download">
      <Poster record={record} />
      <div className="download-info">
        <div className="download-title">{isEpisode ? (item.seriesName ?? item.name) : item.name}</div>
        <div className="card-sub">{isEpisode ? [episodeLabel(item), item.name].filter(Boolean).join(' · ') : item.year}</div>
        <div className={`download-status${record.status === 'failed' ? ' download-failed' : ''}`} role="status">
          {statusText(record)}
        </div>
        {record.status === 'downloading' ? (
          <div className="dialog-progress">
            <div style={{ width: `${Math.round((fraction ?? 0) * 100)}%` }} />
          </div>
        ) : null}
      </div>
      <div className="download-actions">
        {record.status === 'done' ? (
          <a className="btn btn-primary" href={href(`/play/${record.id}`)} data-autofocus={first || undefined}>
            ▶&nbsp; {item.positionTicks > 0 ? 'Resume' : 'Play'}
          </a>
        ) : null}
        {record.status === 'failed' ? (
          <Button variant="primary" onClick={() => void downloads?.retry(record.id)} data-autofocus={first || undefined}>
            Retry
          </Button>
        ) : null}
        <Button
          variant="quiet"
          onClick={() => void downloads?.remove(record.id)}
          aria-label={`${active ? 'Cancel' : 'Remove'} ${item.name}`}
          data-autofocus={first && active ? true : undefined}
        >
          {active ? 'Cancel' : 'Remove'}
        </Button>
      </div>
    </li>
  );
}

/** Everything saved on this device. Works with or without the server. */
export function DownloadsScreen() {
  const records = useDownloads();
  useTitle('Downloads');
  useInitialFocus(records.length === 0);
  const sorted = records.slice().sort(order);
  const total = records.reduce((sum, record) => sum + record.receivedBytes, 0);

  return (
    <>
      <div className="library-head">
        <h1>Downloads</h1>
        <span className="muted">{records.length > 0 ? `${records.length} ${records.length === 1 ? 'video' : 'videos'} · ${formatBytes(total)}` : ''}</span>
      </div>
      {sorted.length === 0 ? (
        <EmptyState title="Nothing downloaded yet">
          <p className="muted">Open a movie or show and choose Download to watch it without a connection.</p>
        </EmptyState>
      ) : (
        <ul className="downloads">
          {sorted.map((record, index) => (
            <DownloadRow key={record.id} record={record} first={index === 0} />
          ))}
        </ul>
      )}
    </>
  );
}
