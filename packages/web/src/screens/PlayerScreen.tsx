import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useTitle } from '../app/useTitle';
import {
  AppError,
  toAppError,
  MAX_FALLBACK_LEVEL,
  PlaybackReporter,
  episodeLabel,
  SEGMENT_LABELS,
  activeSegment,
  formatPosition,
  getEpisodeAfter,
  getItem,
  getSkipSegments,
  negotiatePlayback,
  secondsToTicks,
  subtitleChangeNeedsReload,
  ticksToSeconds,
  type FallbackLevel,
  type MediaItem,
  type PlaybackPlan,
  type PlaybackSnapshot,
} from '@vanitytv/core';
import { client } from '../app/client';
import { clockAfter } from '../app/time';
import { getSettings, playbackCapabilities } from '../app/settings';
import { buildPath, navigate, useRoute } from '../app/router';
import { useAsync } from '../app/useAsync';
import { Button } from '../components/Button';
import {
  BackIcon,
  ExitFullscreenIcon,
  FullscreenIcon,
  MutedIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  VolumeIcon,
} from '../components/Icons';
import { Menu, type MenuOption } from '../components/Menu';
import { ErrorState } from '../components/States';
import { useBackHandler } from '../focus/hooks';
import { focusFirst } from '../focus/navigation';
import { getCapabilities } from '../platform/capabilities';
import { downloads } from '../platform/downloads';

const HIDE_CONTROLS_MS = 3500;
const SEEK_COMMIT_MS = 350;
const UP_NEXT_SECONDS = 10;

const SPEED_OPTIONS: MenuOption<string>[] = [
  { value: '0.5', label: '0.5×' },
  { value: '0.75', label: '0.75×' },
  { value: '1', label: 'Normal' },
  { value: '1.25', label: '1.25×' },
  { value: '1.5', label: '1.5×' },
  { value: '2', label: '2×' },
];
const VOLUME_KEY = 'vanitytv.volume';

function leavePlayer(): void {
  if (window.history.length > 1) window.history.back();
  else navigate('/', { replace: true });
}

export function PlayerScreen({ itemId, offline = false }: { itemId: string; offline?: boolean }) {
  const fromStart = useRoute().query.start === '0';
  // Offline there is no server to ask: use what was saved with the download.
  const item = useAsync(async () => {
    const saved = offline ? downloads?.completed(itemId) : null;
    return saved ? saved.item : getItem(client.context, itemId);
  }, `play:${offline ? 'offline:' : ''}${itemId}`);
  useEffect(() => {
    if (item.status === 'error') focusFirst();
  }, [item.status]);

  if (item.status === 'ready') {
    return <Player item={item.data} offline={offline} startSeconds={fromStart ? 0 : ticksToSeconds(item.data.positionTicks)} />;
  }
  return (
    <div className="player">
      <ExitOnBack />
      {item.status === 'loading' ? (
        <div className="player-center">
          <span className="spinner spinner-large" role="status" aria-label="Loading" />
        </div>
      ) : (
        <div className="player-message">
          <ErrorState error={item.error} onRetry={item.reload} />
          <Button onClick={leavePlayer}>Back</Button>
        </div>
      )}
    </div>
  );
}

function ExitOnBack() {
  useBackHandler(leavePlayer);
  return null;
}

function readVolume(): number {
  try {
    const stored = parseFloat(window.localStorage.getItem(VOLUME_KEY) ?? '');
    return stored >= 0 && stored <= 1 ? stored : 1;
  } catch {
    return 1;
  }
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => void;
}
interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
}

/** A plan that plays a downloaded file straight from this device. */
function localPlan(itemId: string): PlaybackPlan | null {
  const record = downloads?.completed(itemId);
  if (!downloads || !record) return null;
  return {
    itemId,
    mediaSourceId: record.mediaSourceId,
    playSessionId: null,
    method: 'DirectPlay',
    url: downloads.fileUrl(record),
    isHls: false,
    level: 0,
    runtimeTicks: null,
    container: null,
    audioTracks: [],
    audioIndex: null,
    subtitleTracks: [],
    subtitleIndex: null,
  };
}

function Player({ item, startSeconds, offline }: { item: MediaItem; startSeconds: number; offline: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<HTMLTrackElement>(null);
  const playButtonRef = useRef<HTMLButtonElement>(null);

  const [plan, setPlan] = useState<PlaybackPlan | null>(null);
  const [lastPlan, setLastPlan] = useState<PlaybackPlan | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [paused, setPaused] = useState(true);
  const [buffering, setBuffering] = useState(true);
  const [time, setTime] = useState(startSeconds);
  const [mediaDuration, setMediaDuration] = useState(0);
  const [volume, setVolume] = useState(readVolume);
  const [muted, setMuted] = useState(false);
  const [controls, setControls] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [subtitleIndex, setSubtitleIndex] = useState<number | null>(null);
  const [subtitleSrc, setSubtitleSrc] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Read once per video: changing settings mid-playback should not disturb it.
  const settings = useRef(getSettings()).current;
  const [speed, setSpeed] = useState(settings.defaultSpeed);
  const [local, setLocal] = useState(false);
  const segments = useAsync(async () => (offline ? [] : getSkipSegments(client.context, item.id)), `segments:${item.id}`);
  /** Position being previewed while seeking, before it is applied. */
  const [scrub, setScrub] = useState<number | null>(null);
  /** Seconds until the next episode starts, while the prompt is showing. */
  const [upNext, setUpNext] = useState<number | null>(null);

  const next = useAsync(
    async () => {
      if (item.type !== 'Episode') return null;
      if (offline) return downloads?.nextDownloadedEpisode(item)?.item ?? null;
      return getEpisodeAfter(client.context, item);
    },
    `after:${item.id}`,
  );
  const nextEpisode = next.data ?? null;
  useTitle(item.type === 'Episode' && item.seriesName ? `${item.seriesName}: ${item.name}` : item.name);

  // Mutable playback session state that event handlers need without re-rendering.
  const session = useRef({
    reporter: null as PlaybackReporter | null,
    loadId: 0,
    /** Where the next stream should start. */
    resumeAt: startSeconds,
    /** Last known good position of the current stream. */
    position: startSeconds,
    /** True while the current stream is actually producing time updates. */
    live: false,
    /** Raised each time a stream fails to play. */
    failLevel: 0 as FallbackLevel,
    hideTimer: 0,
    seekTimer: 0,
    scrub: null as number | null,
    pointerType: 'mouse',
    dragging: false,
  }).current;

  const duration = plan?.runtimeTicks ? ticksToSeconds(plan.runtimeTicks) : mediaDuration;

  const snapshot = (): PlaybackSnapshot => {
    const video = videoRef.current;
    return {
      positionSeconds: session.position,
      paused: video ? video.paused : true,
      muted: video ? video.muted : false,
      volume: (video ? video.volume : 1) * 100,
      audioIndex: plan?.audioIndex ?? null,
      subtitleIndex,
    };
  };

  const stopReporting = useCallback(async () => {
    const reporter = session.reporter;
    session.reporter = null;
    session.live = false;
    if (reporter) await reporter.stop({ positionSeconds: session.position });
  }, [session]);

  /** Asks the server for a stream and starts it at `at` seconds. */
  const prepare = useCallback(
    async (options: { audioIndex?: number | null; subtitleIndex?: number | null }, at: number) => {
      const loadId = ++session.loadId;
      await stopReporting();
      if (loadId !== session.loadId) return;
      session.resumeAt = at;
      session.position = at;
      setPlan(null);
      setError(null);
      setBuffering(true);
      try {
        let nextPlan = offline ? localPlan(item.id) : null;
        let usingLocal = nextPlan !== null;
        if (!nextPlan) {
          try {
            nextPlan = await negotiatePlayback(client.context, item.id, playbackCapabilities(), {
              ...options,
              level: session.failLevel,
            });
          } catch (e) {
            // The connection dropped: fall back to the downloaded copy if there is one.
            const kind = toAppError(e).kind;
            nextPlan = kind === 'network' || kind === 'timeout' ? localPlan(item.id) : null;
            if (!nextPlan) throw e;
            usingLocal = true;
          }
        }
        if (loadId !== session.loadId) return;
        setLocal(usingLocal);
        setSubtitleIndex(nextPlan.subtitleIndex);
        setPlan(nextPlan);
        setLastPlan(nextPlan);
      } catch (e) {
        if (loadId === session.loadId) setError(e);
      }
    },
    [item.id, offline, session, stopReporting],
  );

  useEffect(() => {
    void prepare(settings.subtitles === 'off' ? { subtitleIndex: null } : {}, startSeconds);
    return () => {
      session.loadId++;
      void stopReporting();
    };
    // Runs once per item: PlayerScreen is keyed by item id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Attach the stream to the <video> element.
  useEffect(() => {
    const video = videoRef.current;
    if (!plan || !video) return;
    let cancelled = false;
    let hls: { destroy: () => void } | null = null;
    const startAt = session.resumeAt;

    const fail = () => {
      if (cancelled) return;
      cancelled = true;
      if (session.failLevel < MAX_FALLBACK_LEVEL) {
        // Direct play failed, or a remux did: lean harder on the server.
        session.failLevel = (session.failLevel + 1) as FallbackLevel;
        void prepare({ audioIndex: plan.audioIndex, subtitleIndex: plan.subtitleIndex }, session.position);
      } else {
        setError(new AppError('playback', 'This video could not be played on this device.'));
      }
    };
    const onLoadedMetadata = () => {
      // A new stream starts at normal speed; keep the viewer's choice.
      video.playbackRate = speedRef.current;
      if (startAt > 0 && Math.abs(video.currentTime - startAt) > 1) video.currentTime = startAt;
    };
    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('error', fail);
    video.volume = volume;
    video.muted = muted;

    if (plan.isHls && getCapabilities().hls === 'mse') {
      import('hls.js/light').then(({ default: Hls }) => {
        if (cancelled) return;
        const instance = new Hls({ startPosition: startAt > 0 ? startAt : -1 });
        hls = instance;
        let recovered = false;
        instance.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
            recovered = true;
            instance.recoverMediaError();
          } else {
            fail();
          }
        });
        instance.loadSource(plan.url);
        instance.attachMedia(video);
      }, fail);
    } else {
      video.src = plan.url;
    }

    return () => {
      cancelled = true;
      session.live = false;
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('error', fail);
      if (hls) hls.destroy();
      video.removeAttribute('src');
      video.load();
    };
    // `volume`/`muted` are applied live elsewhere; only a new plan re-attaches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);

  // Text subtitles: fetch the WebVTT file and hand it to the browser as a track.
  useEffect(() => {
    const track = plan?.subtitleTracks.find((t) => t.index === subtitleIndex);
    if (!track || track.delivery !== 'external' || !track.url) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    fetch(track.url)
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.text();
      })
      .then((text) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
        setSubtitleSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setNotice('Subtitles could not be loaded.');
      });
    return () => {
      cancelled = true;
      setSubtitleSrc(null);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [plan, subtitleIndex]);

  useEffect(() => {
    if (trackRef.current) trackRef.current.track.mode = 'showing';
  }, [subtitleSrc]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // ----- Controls visibility -----

  const poke = useCallback(() => {
    setControls(true);
    window.clearTimeout(session.hideTimer);
    const arm = () => {
      session.hideTimer = window.setTimeout(() => {
        const video = videoRef.current;
        const busy = !video || video.paused || session.dragging || !!document.querySelector('.menu-list');
        if (busy) arm();
        else setControls(false);
      }, HIDE_CONTROLS_MS);
    };
    arm();
  }, [session]);

  useEffect(() => {
    poke();
    return () => {
      window.clearTimeout(session.hideTimer);
      window.clearTimeout(session.seekTimer);
    };
  }, [poke, session]);

  // Whenever the controls (re)appear, make sure a remote has something focused.
  useEffect(() => {
    if (!controls || error || upNext !== null) return;
    const active = document.activeElement;
    if (!active || active === document.body || !rootRef.current?.contains(active)) playButtonRef.current?.focus();
  }, [controls, error, upNext, plan]);

  useEffect(() => {
    if (error || upNext !== null) focusFirst();
  }, [error, upNext]);

  // ----- Actions -----

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video || !plan) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  };

  const seekTo = (seconds: number) => {
    const video = videoRef.current;
    if (!video || !plan) return;
    const limit = duration > 0 ? Math.max(0, duration - 1) : Infinity;
    const target = Math.min(Math.max(0, seconds), limit);
    session.position = target;
    session.scrub = null;
    setScrub(null);
    setTime(target);
    video.currentTime = target;
  };

  /** Moves the target position; the seek itself happens once the presses stop. */
  const seekBy = (delta: number) => {
    const video = videoRef.current;
    if (!video || !plan) return;
    const base = session.scrub ?? video.currentTime;
    const limit = duration > 0 ? Math.max(0, duration - 1) : base + delta;
    const target = Math.min(Math.max(0, base + delta), limit);
    session.scrub = target;
    setScrub(target);
    window.clearTimeout(session.seekTimer);
    session.seekTimer = window.setTimeout(() => seekTo(target), SEEK_COMMIT_MS);
  };

  const changeVolume = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    const clamped = Math.min(1, Math.max(0, value));
    video.volume = clamped;
    video.muted = clamped === 0;
    try {
      window.localStorage.setItem(VOLUME_KEY, String(clamped));
    } catch {
      // Remembering the volume is optional.
    }
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (video) video.muted = !video.muted;
  };

  const toggleFullscreen = () => {
    const doc = document as FullscreenDocument;
    const root = rootRef.current as FullscreenElement | null;
    if (!root) return;
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      if (doc.exitFullscreen) void doc.exitFullscreen();
      else doc.webkitExitFullscreen?.();
    } else if (root.requestFullscreen) {
      void root.requestFullscreen().catch(() => undefined);
    } else {
      root.webkitRequestFullscreen?.();
    }
  };

  useEffect(() => {
    const onChange = () => {
      const doc = document as FullscreenDocument;
      setFullscreen(!!(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  const exit = async () => {
    // Give the final position a moment to reach the server so the page we
    // return to shows the new resume point.
    await Promise.race([stopReporting(), new Promise((resolve) => window.setTimeout(resolve, 1500))]);
    leavePlayer();
  };

  const playNext = async () => {
    if (!nextEpisode) return;
    await Promise.race([stopReporting(), new Promise((resolve) => window.setTimeout(resolve, 1500))]);
    navigate(buildPath(`/play/${nextEpisode.id}`, { start: '0' }), { replace: true });
  };

  const chooseAudio = (index: number) => {
    if (!plan || index === plan.audioIndex) return;
    void prepare({ audioIndex: index, subtitleIndex }, session.position);
  };

  const chooseSubtitle = (index: number | null) => {
    if (!plan || index === subtitleIndex) return;
    if (subtitleChangeNeedsReload({ ...plan, subtitleIndex }, index)) {
      void prepare({ audioIndex: plan.audioIndex, subtitleIndex: index }, session.position);
    } else {
      setSubtitleIndex(index);
    }
  };

  useBackHandler(() => void exit());

  // ----- Video events -----

  const onPlaying = () => {
    setBuffering(false);
    if (!plan) return;
    session.live = true;
    if (!session.reporter && !offline) {
      session.reporter = new PlaybackReporter(client.context, plan);
      void session.reporter.start(snapshot());
    }
  };

  const onTimeUpdate = () => {
    const video = videoRef.current;
    if (!video || !session.live || video.seeking) return;
    session.position = video.currentTime;
    setTime(video.currentTime);
    void session.reporter?.update(snapshot());
    // Offline the resume point lives with the download.
    if (offline) downloads?.setPosition(item.id, secondsToTicks(video.currentTime));
  };

  const reportNow = () => void session.reporter?.update(snapshot(), true);

  const onEnded = async () => {
    if (duration > 0) session.position = duration;
    if (offline) downloads?.setPosition(item.id, 0, true);
    await stopReporting();
    if (nextEpisode && settings.nextEpisode === 'immediately') void playNext();
    else if (nextEpisode && settings.nextEpisode === 'countdown') setUpNext(UP_NEXT_SECONDS);
    else leavePlayer();
  };

  // Keep the screen from dimming while a video is playing (matters on phones).
  useEffect(() => {
    const wakeLock = (navigator as { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    if (paused || !wakeLock) return;
    let released = false;
    let lock: { release: () => Promise<void> } | null = null;
    wakeLock.request('screen').then(
      (sentinel) => {
        if (released) void sentinel.release().catch(() => undefined);
        else lock = sentinel;
      },
      () => undefined,
    );
    return () => {
      released = true;
      if (lock) void lock.release().catch(() => undefined);
    };
  }, [paused]);

  // Count down to the next episode.
  useEffect(() => {
    if (upNext === null) return;
    if (upNext <= 0) {
      void playNext();
      return;
    }
    const timer = window.setTimeout(() => setUpNext((n) => (n === null ? null : n - 1)), 1000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upNext]);

  const speedRef = useRef(speed);
  speedRef.current = speed;
  const chooseSpeed = (value: number) => {
    setSpeed(value);
    if (videoRef.current) videoRef.current.playbackRate = value;
  };

  const skippable = plan && !error && upNext === null ? activeSegment(segments.data ?? [], time) : null;
  const skipSegment = () => {
    if (skippable) seekTo(skippable.endSeconds);
  };
  // "Skip intros automatically": once per segment, so seeking back into an
  // intro on purpose lets it play.
  const autoSkipped = useRef<number | null>(null);
  const skipStart = skippable ? skippable.startSeconds : null;
  useEffect(() => {
    if (!skippable || !settings.autoSkipIntros || autoSkipped.current === skippable.startSeconds) return;
    if (skippable.kind !== 'intro' && skippable.kind !== 'recap') return;
    autoSkipped.current = skippable.startSeconds;
    seekTo(skippable.endSeconds);
    setNotice(skippable.kind === 'intro' ? 'Skipped intro' : 'Skipped recap');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skipStart]);

  // ----- Keyboard and remote -----

  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyHandler.current = (event) => {
    if (!plan || error || upNext !== null || event.altKey || event.ctrlKey || event.metaKey) return;
    const wasVisible = controls;
    poke();
    if (document.querySelector('.menu-list')) return;

    const { key, keyCode } = event;
    const consume = (action: () => void) => {
      action();
      event.preventDefault();
      event.stopPropagation();
    };
    const video = videoRef.current;

    // Dedicated media keys on keyboards and TV remotes.
    if (key === 'MediaPlayPause' || keyCode === 179 || keyCode === 10252) return consume(togglePlay);
    if (key === 'MediaPlay' || keyCode === 415) return consume(() => void video?.play().catch(() => undefined));
    if (key === 'MediaPause' || keyCode === 19) return consume(() => video?.pause());
    if (key === 'MediaStop' || keyCode === 413) return consume(() => void exit());
    if (key === 'MediaFastForward' || keyCode === 417) return consume(() => seekBy(settings.seekForwardSeconds));
    if (key === 'MediaRewind' || keyCode === 412) return consume(() => seekBy(-settings.seekBackSeconds));
    if (key === 'MediaTrackNext' && nextEpisode) return consume(() => void playNext());

    const active = document.activeElement;
    const onControl = wasVisible && !!active && active !== document.body && !!rootRef.current?.contains(active);
    if (key === 'k' || (key === ' ' && !onControl)) return consume(togglePlay);
    if (key === 'f') return consume(toggleFullscreen);
    if (key === 'm') return consume(toggleMute);
    if (key === 's' && skippable) return consume(skipSegment);

    // With the controls hidden the remote drives playback directly.
    if (!wasVisible) {
      // The Skip button is the only thing on screen, so OK presses it.
      if ((key === 'Enter' || keyCode === 13) && skippable) return consume(skipSegment);
      if (key === 'Enter' || keyCode === 13) return consume(togglePlay);
      if (key === 'ArrowLeft' || keyCode === 37) return consume(() => seekBy(-10));
      if (key === 'ArrowRight' || keyCode === 39) return consume(() => seekBy(10));
      if (key === 'ArrowUp' || key === 'ArrowDown' || keyCode === 38 || keyCode === 40) return consume(() => undefined);
    }
  };
  useEffect(() => {
    // Capture phase: runs before the app-wide arrow-key navigation.
    const listener = (event: KeyboardEvent) => keyHandler.current(event);
    document.addEventListener('keydown', listener, true);
    return () => document.removeEventListener('keydown', listener, true);
  }, []);

  const onSliderKey = (event: ReactKeyboardEvent, back: () => void, forward: () => void) => {
    if (event.key === 'ArrowLeft') back();
    else if (event.key === 'ArrowRight') forward();
    else return;
    event.preventDefault();
  };

  // ----- Seek bar pointer handling -----

  const fractionAt = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return rect.width > 0 ? Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) : 0;
  };
  const onSeekPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    session.dragging = true;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Dragging still works without capture, just less forgivingly.
    }
    session.scrub = fractionAt(event) * duration;
    setScrub(session.scrub);
  };
  const onSeekPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!session.dragging) return;
    session.scrub = fractionAt(event) * duration;
    setScrub(session.scrub);
  };
  const onSeekPointerUp = () => {
    if (!session.dragging) return;
    session.dragging = false;
    if (session.scrub !== null) seekTo(session.scrub);
  };

  // ----- Render -----

  const shown = scrub ?? time;
  const percent = duration > 0 ? Math.min(100, (shown / duration) * 100) : 0;
  const isEpisode = item.type === 'Episode';
  const title = isEpisode ? (item.seriesName ?? item.name) : item.name;
  const subtitle = isEpisode ? [episodeLabel(item), item.name].filter(Boolean).join(' · ') : item.year ? String(item.year) : '';

  // While a new stream is being negotiated the menus keep showing the previous
  // tracks, so focus stays where the user left it.
  const tracks = plan ?? lastPlan;
  const audioOptions: MenuOption<string>[] = (tracks?.audioTracks ?? []).map((t) => ({ value: String(t.index), label: t.label }));
  const subtitleOptions: MenuOption<string>[] = [
    { value: 'off', label: 'Off' },
    ...(tracks?.subtitleTracks ?? []).map((t) => ({ value: String(t.index), label: t.label })),
  ];

  return (
    <div
      ref={rootRef}
      className={`player${controls ? '' : ' player-idle'}`}
      onMouseMove={poke}
      onPointerDown={(event) => {
        session.pointerType = event.pointerType;
      }}
    >
      <video
        ref={videoRef}
        className="player-video"
        autoPlay
        playsInline
        onClick={() => {
          // Touch: a tap shows or hides the controls. Mouse: a click plays or pauses.
          if (session.pointerType === 'touch') {
            if (controls) setControls(false);
            else poke();
          } else {
            togglePlay();
          }
        }}
        onDoubleClick={toggleFullscreen}
        onPlay={() => {
          setPaused(false);
          poke();
          reportNow();
        }}
        onPause={() => {
          setPaused(true);
          poke();
          reportNow();
        }}
        onPlaying={onPlaying}
        onCanPlay={() => setBuffering(false)}
        onWaiting={() => setBuffering(true)}
        onSeeking={() => setBuffering(true)}
        onSeeked={reportNow}
        onTimeUpdate={onTimeUpdate}
        onDurationChange={(event) => {
          const d = event.currentTarget.duration;
          setMediaDuration(isFinite(d) ? d : 0);
        }}
        onVolumeChange={(event) => {
          setVolume(event.currentTarget.volume);
          setMuted(event.currentTarget.muted);
          reportNow();
        }}
        onEnded={() => void onEnded()}
      >
        {subtitleSrc ? <track ref={trackRef} key={subtitleSrc} kind="subtitles" src={subtitleSrc} default /> : null}
      </video>

      {buffering && !error && upNext === null ? (
        <div className="player-center">
          <span className="spinner spinner-large" role="status" aria-label="Loading video" />
        </div>
      ) : null}

      {notice ? (
        <div className="player-notice" role="status">
          {notice}
        </div>
      ) : null}

      {skippable ? (
        <button type="button" className="btn btn-secondary player-skip" onClick={skipSegment}>
          {SEGMENT_LABELS[skippable.kind]} ⏭
        </button>
      ) : null}

      {error ? (
        <div className="player-message">
          <ErrorState
            error={error}
            onRetry={() => {
              session.failLevel = 0;
              void prepare({}, session.position);
            }}
          />
          <Button onClick={() => void exit()}>Back</Button>
        </div>
      ) : null}

      {upNext !== null && nextEpisode ? (
        <div className="player-message" role="dialog" aria-label="Next episode">
          <p className="muted">Next episode in {upNext}</p>
          <h2>{[episodeLabel(nextEpisode), nextEpisode.name].filter(Boolean).join(' · ')}</h2>
          <div className="actions">
            <Button variant="primary" onClick={() => void playNext()} data-autofocus>
              Play now
            </Button>
            <Button onClick={leavePlayer}>Cancel</Button>
          </div>
        </div>
      ) : null}

      {!error && upNext === null ? (
        <div className="player-controls" aria-hidden={!controls}>
          <div className="player-top">
            <button type="button" className="player-button" aria-label="Back" onClick={() => void exit()}>
              <BackIcon />
            </button>
            <div className="player-titles">
              <div className="player-title">{title}</div>
              {subtitle ? <div className="player-subtitle">{subtitle}</div> : null}
            </div>
            {duration > 0 && shown < duration ? (
              <span className="player-clock">Ends at {clockAfter((duration - shown) / 60 / (speed || 1))}</span>
            ) : null}
            {plan ? (
              <span className="player-method">{local ? 'Downloaded' : plan.method === 'Transcode' ? 'Transcoding' : 'Direct play'}</span>
            ) : null}
          </div>

          <div className="player-bottom">
            <div className="player-seek-row">
              <span className="player-time">{formatPosition(secondsToTicks(shown))}</span>
              <div
                className="player-seek"
                role="slider"
                tabIndex={0}
                aria-label="Seek"
                aria-valuemin={0}
                aria-valuemax={Math.round(duration)}
                aria-valuenow={Math.round(shown)}
                aria-valuetext={`${formatPosition(secondsToTicks(shown))} of ${formatPosition(secondsToTicks(duration))}`}
                onKeyDown={(event) => onSliderKey(event, () => seekBy(-10), () => seekBy(10))}
                onPointerDown={onSeekPointerDown}
                onPointerMove={onSeekPointerMove}
                onPointerUp={onSeekPointerUp}
                onPointerCancel={onSeekPointerUp}
              >
                <div className="player-seek-track">
                  <div className="player-seek-fill" style={{ width: `${percent}%` }} />
                </div>
                <div className="player-seek-thumb" style={{ left: `${percent}%` }} />
              </div>
              <span className="player-time">{duration > 0 ? formatPosition(secondsToTicks(duration)) : '--:--'}</span>
            </div>

            <div className="player-buttons">
              <button type="button" className="player-button player-text-button" aria-label={`Back ${settings.seekBackSeconds} seconds`} onClick={() => seekBy(-settings.seekBackSeconds)}>
                −{settings.seekBackSeconds}
              </button>
              <button
                type="button"
                ref={playButtonRef}
                className="player-button player-button-main"
                aria-label={paused ? 'Play' : 'Pause'}
                onClick={togglePlay}
                data-autofocus
              >
                {paused ? <PlayIcon /> : <PauseIcon />}
              </button>
              <button type="button" className="player-button player-text-button" aria-label={`Forward ${settings.seekForwardSeconds} seconds`} onClick={() => seekBy(settings.seekForwardSeconds)}>
                +{settings.seekForwardSeconds}
              </button>
              {nextEpisode ? (
                <button type="button" className="player-button" aria-label="Next episode" onClick={() => void playNext()}>
                  <NextIcon />
                </button>
              ) : null}

              <div className="player-spacer" />

              <Menu
                label="Speed"
                value={String(speed)}
                options={SPEED_OPTIONS}
                onSelect={(value) => chooseSpeed(Number(value))}
                placement="up"
                align="right"
              />
              {audioOptions.length > 1 && tracks?.audioIndex != null ? (
                <Menu
                  label="Audio"
                  value={String(tracks.audioIndex)}
                  options={audioOptions}
                  onSelect={(value) => chooseAudio(Number(value))}
                  placement="up"
                  align="right"
                />
              ) : null}
              {subtitleOptions.length > 1 ? (
                <Menu
                  label="Subtitles"
                  value={subtitleIndex === null ? 'off' : String(subtitleIndex)}
                  options={subtitleOptions}
                  onSelect={(value) => chooseSubtitle(value === 'off' ? null : Number(value))}
                  placement="up"
                  align="right"
                />
              ) : null}
              <button type="button" className="player-button" aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted} onClick={toggleMute}>
                {muted || volume === 0 ? <MutedIcon /> : <VolumeIcon />}
              </button>
              <div
                className="player-volume"
                role="slider"
                tabIndex={0}
                aria-label="Volume"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round((muted ? 0 : volume) * 100)}
                onKeyDown={(event) => onSliderKey(event, () => changeVolume(volume - 0.05), () => changeVolume(volume + 0.05))}
                onPointerDown={(event) => changeVolume(fractionAt(event))}
              >
                <div className="player-seek-track">
                  <div className="player-seek-fill" style={{ width: `${(muted ? 0 : volume) * 100}%` }} />
                </div>
              </div>
              <button
                type="button"
                className="player-button"
                aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
                onClick={toggleFullscreen}
              >
                {fullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
