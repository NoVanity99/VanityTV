import { getSessionApi } from '@jellyfin/sdk/lib/utils/api/session-api';
import { TICKS_PER_SECOND } from '../items';
import type { ApiContext } from '../library';
import type { PlaybackPlan } from './negotiate';

export interface PlaybackSnapshot {
  positionSeconds: number;
  paused: boolean;
  muted: boolean;
  /** 0-100 */
  volume: number;
  audioIndex: number | null;
  subtitleIndex: number | null;
}

export const secondsToTicks = (seconds: number): number => Math.max(0, Math.round(seconds * TICKS_PER_SECOND));
export const ticksToSeconds = (ticks: number): number => ticks / TICKS_PER_SECOND;

/**
 * Tells the server what is being watched so resume points, watched state and
 * the "now playing" dashboard stay in sync with other clients.
 *
 * Call start() once playback begins, update() as often as you like (it sends
 * at most one report per interval unless forced), and stop() when done.
 * Reporting failures never interrupt playback.
 */
export class PlaybackReporter {
  private started = false;
  private stopped = false;
  private lastSentAt = 0;

  constructor(
    private readonly ctx: ApiContext,
    private readonly plan: PlaybackPlan,
    private readonly intervalMs = 10_000,
    private readonly now: () => number = Date.now,
  ) {}

  private body(snapshot: PlaybackSnapshot) {
    return {
      ItemId: this.plan.itemId,
      MediaSourceId: this.plan.mediaSourceId,
      PlaySessionId: this.plan.playSessionId,
      PlayMethod: this.plan.method,
      PositionTicks: secondsToTicks(snapshot.positionSeconds),
      IsPaused: snapshot.paused,
      IsMuted: snapshot.muted,
      VolumeLevel: Math.round(snapshot.volume),
      AudioStreamIndex: snapshot.audioIndex,
      SubtitleStreamIndex: snapshot.subtitleIndex ?? -1,
      CanSeek: true,
    };
  }

  async start(snapshot: PlaybackSnapshot): Promise<void> {
    if (this.started || this.stopped) return;
    this.started = true;
    this.lastSentAt = this.now();
    try {
      await getSessionApi(this.ctx.api).reportPlaybackStart({ playbackStartInfo: this.body(snapshot) });
    } catch {
      // Not fatal: progress reports will still carry the position.
    }
  }

  /** Returns true when a report was sent. */
  async update(snapshot: PlaybackSnapshot, force = false): Promise<boolean> {
    if (!this.started || this.stopped) return false;
    const now = this.now();
    if (!force && now - this.lastSentAt < this.intervalMs) return false;
    this.lastSentAt = now;
    try {
      await getSessionApi(this.ctx.api).reportPlaybackProgress({ playbackProgressInfo: this.body(snapshot) });
    } catch {
      // Try again at the next interval.
    }
    return true;
  }

  /** Reports the final position. Also ends any transcode running for this session. */
  async stop(snapshot: Pick<PlaybackSnapshot, 'positionSeconds'>): Promise<void> {
    if (!this.started || this.stopped) return;
    this.stopped = true;
    try {
      await getSessionApi(this.ctx.api).reportPlaybackStopped({
        playbackStopInfo: {
          ItemId: this.plan.itemId,
          MediaSourceId: this.plan.mediaSourceId,
          PlaySessionId: this.plan.playSessionId,
          PositionTicks: secondsToTicks(snapshot.positionSeconds),
        },
      });
    } catch {
      // Nothing useful to do; the server times the session out on its own.
    }
  }
}
