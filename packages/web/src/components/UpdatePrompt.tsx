import { useEffect, useState } from 'react';
import { checkForUpdate, type AvailableUpdate, type UpdateTarget } from '@vanitytv/core';
import { UPDATE_REPOSITORY } from '../app/config';
import { useBackHandler } from '../focus/hooks';
import { focusFirst } from '../focus/navigation';
import { installUpdate, updateTarget } from '../platform/updater';
import { Button } from './Button';

const RECHECK_MS = 6 * 60 * 60 * 1000;

type Phase =
  | { step: 'offer' }
  | { step: 'downloading'; fraction: number }
  | { step: 'installing' }
  | { step: 'handedOver' }
  | { step: 'failed' };

/**
 * Packaged apps check GitHub for a newer release at launch and offer to
 * install it. `paused` holds the offer back (during playback).
 */
export function UpdatePrompt({ paused }: { paused: boolean }) {
  const [update, setUpdate] = useState<AvailableUpdate | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    const target = updateTarget();
    if (!target) return;
    let cancelled = false;
    const check = () => {
      checkForUpdate({ repository: UPDATE_REPOSITORY, currentVersion: __APP_VERSION__, target }).then(
        (found) => {
          if (!cancelled && found) setUpdate(found);
        },
        () => {
          // Offline or rate limited: try again at the next check.
        },
      );
    };
    check();
    const timer = window.setInterval(check, RECHECK_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  if (!update || paused || dismissed === update.version) return null;
  return <UpdateDialog update={update} target={updateTarget()} onClose={() => setDismissed(update.version)} />;
}

function UpdateDialog({ update, target, onClose }: { update: AvailableUpdate; target: UpdateTarget | null; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>({ step: 'offer' });
  const busy = phase.step === 'downloading' || phase.step === 'installing';

  // Remember where the user was so closing the dialog puts them back.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    focusFirst();
    return () => {
      if (previous && document.contains(previous)) previous.focus();
      else focusFirst();
    };
  }, []);
  useEffect(() => {
    focusFirst();
  }, [phase.step]);

  useBackHandler(() => {
    if (!busy) onClose();
    return true;
  });

  async function start() {
    setPhase({ step: 'downloading', fraction: 0 });
    try {
      const outcome = await installUpdate(update, (fraction) => setPhase({ step: 'downloading', fraction }));
      setPhase({ step: outcome });
    } catch {
      setPhase({ step: 'failed' });
    }
  }

  return (
    <div className="dialog-layer">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="update-title" data-focus-trap>
        <h2 id="update-title">Update available</h2>
        <p className="muted">
          VanityTV {update.version} is ready. You have {__APP_VERSION__}.
        </p>

        {phase.step === 'downloading' ? (
          <div role="status">
            <p>Downloading… {Math.round(phase.fraction * 100)}%</p>
            <div className="dialog-progress">
              <div style={{ width: `${Math.round(phase.fraction * 100)}%` }} />
            </div>
          </div>
        ) : null}
        {phase.step === 'installing' ? <p role="status">Installing. VanityTV will restart in a moment.</p> : null}
        {phase.step === 'handedOver' ? (
          <p role="status">
            {target === 'android'
              ? 'The download has started in your browser. Open the downloaded file to install the update.'
              : 'The download has opened. Quit VanityTV, then drag the new VanityTV into Applications and choose Replace.'}
          </p>
        ) : null}
        {phase.step === 'failed' ? (
          <div className="notice notice-error" role="alert">
            <strong>The update could not be downloaded.</strong>
            <p>Check your internet connection and try again.</p>
          </div>
        ) : null}

        {busy ? null : (
          <div className="actions">
            {phase.step === 'offer' || phase.step === 'failed' ? (
              <Button variant="primary" onClick={() => void start()} data-autofocus>
                {phase.step === 'failed' ? 'Try again' : 'Update now'}
              </Button>
            ) : null}
            <Button variant={phase.step === 'handedOver' ? 'primary' : 'quiet'} onClick={onClose} data-autofocus={phase.step === 'handedOver' || undefined}>
              {phase.step === 'handedOver' ? 'Close' : 'Later'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
