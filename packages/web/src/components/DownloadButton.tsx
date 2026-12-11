import { useState } from 'react';
import { downloadFraction, type MediaItem } from '@vanitytv/core';
import { describeError, type ErrorText } from '../app/errorText';
import { href } from '../app/router';
import { downloads, useDownloads } from '../platform/downloads';
import { Button } from './Button';
import { ErrorNotice } from './ErrorNotice';

const percent = (fraction: number | null) => (fraction === null ? '' : ` ${Math.round(fraction * 100)}%`);

/**
 * Saves a movie or episode, or every episode of a show, for watching
 * offline. Renders nothing where the app cannot store files.
 */
export function DownloadButton({ item }: { item: MediaItem }) {
  const records = useDownloads();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorText | null>(null);
  if (!downloads || (item.type !== 'Movie' && item.type !== 'Episode' && item.type !== 'Series')) return null;
  const manager = downloads;

  const run = (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    action().then(
      () => setBusy(false),
      (e: unknown) => {
        setError(describeError(e));
        setBusy(false);
      },
    );
  };
  const manage = (label: string) => (
    <a className="btn btn-secondary" href={href('/downloads')}>
      {label}
    </a>
  );

  let button;
  if (item.type === 'Series') {
    const mine = records.filter((r) => r.item.seriesId === item.id);
    const done = mine.filter((r) => r.status === 'done').length;
    const active = mine.some((r) => r.status === 'queued' || r.status === 'downloading');
    if (active) button = manage(`⤓ Downloading ${done}/${mine.length}`);
    else if (mine.length > 0 && done === mine.length) {
      button = (
        <>
          {manage(`✓ ${done} downloaded`)}
          <Button busy={busy} onClick={() => run(() => manager.addSeries(item.id))}>
            Check for new episodes
          </Button>
        </>
      );
    } else {
      button = (
        <Button busy={busy} onClick={() => run(() => manager.addSeries(item.id))}>
          {busy ? 'Preparing…' : mine.length > 0 ? '⤓ Download the rest' : '⤓ Download all episodes'}
        </Button>
      );
    }
  } else {
    const record = records.find((r) => r.id === item.id);
    if (!record || record.status === 'failed') {
      button = (
        <Button busy={busy} onClick={() => run(() => manager.add(item))}>
          {busy ? 'Preparing…' : record ? '⤓ Retry download' : '⤓ Download'}
        </Button>
      );
    } else if (record.status === 'done') {
      button = manage('✓ Downloaded');
    } else {
      button = manage(record.status === 'queued' ? '⤓ Waiting to download' : `⤓ Downloading${percent(downloadFraction(record))}`);
    }
  }

  return (
    <>
      {button}
      {error ? (
        <div className="download-error">
          <ErrorNotice error={error} />
        </div>
      ) : null}
    </>
  );
}
