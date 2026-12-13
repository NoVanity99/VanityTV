package com.novanity.vanitytv;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.ResolvingDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.LibraryResult;
import androidx.media3.session.MediaLibraryService;
import androidx.media3.session.MediaSession;
import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.common.util.concurrent.SettableFuture;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * VanityTV on the car screen (Android Auto): browse the libraries and listen
 * to movies and episodes. Sound only; cars do not allow video from the phone.
 * Watching continues later, in the app, from where listening stopped.
 */
public class AutoMediaService extends MediaLibraryService {

    private static final long REPORT_EVERY_MS = 10000;
    private static final long TICKS_PER_MS = 10000;

    /** Apps allowed to browse and control: the car, the assistant and the system. */
    private static final Set<String> TRUSTED_PACKAGES = new HashSet<>(
        Arrays.asList(
            "com.google.android.projection.gearhead",
            "com.google.android.googlequicksearchbox",
            "com.google.android.carassistant",
            "com.google.android.wearable.app",
            "com.android.systemui",
            "com.google.android.autosimulator"
        )
    );

    private final ExecutorService background = Executors.newFixedThreadPool(3);
    private final Handler main = new Handler(Looper.getMainLooper());
    private ExoPlayer player;
    private MediaLibrarySession librarySession;

    /** The title being reported to the server, and the last known place in it. */
    private AutoCatalog.PlayInfo current;
    private long lastPositionMs;

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (player != null && current != null) {
                lastPositionMs = player.getCurrentPosition();
                if (player.isPlaying()) report("/Sessions/Playing/Progress", current, lastPositionMs, false);
            }
            main.postDelayed(this, REPORT_EVERY_MS);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        // Every request to the server carries the sign-in; nothing else does.
        DataSource.Factory http = new DefaultHttpDataSource.Factory().setUserAgent("VanityTV").setAllowCrossProtocolRedirects(true);
        DataSource.Factory signed = new ResolvingDataSource.Factory(http, dataSpec -> {
            AutoSession session = AutoSession.load(this);
            if (session == null || !dataSpec.uri.toString().startsWith(session.serverUrl + "/")) return dataSpec;
            Map<String, String> headers = new HashMap<>();
            headers.put("Authorization", JellyfinApi.authorization(session));
            return dataSpec.withAdditionalHeaders(headers);
        });

        AudioAttributes audio = new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build();
        player = new ExoPlayer.Builder(this)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(this).setDataSourceFactory(signed))
            .setAudioAttributes(audio, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build();
        // Never decode the picture, even when playing the plain file.
        player.setTrackSelectionParameters(
            player.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, true).build()
        );
        player.addListener(new Reporter());
        librarySession = new MediaLibrarySession.Builder(this, player, new LibraryCallback()).build();
        main.postDelayed(tick, REPORT_EVERY_MS);
    }

    @Nullable
    @Override
    public MediaLibrarySession onGetSession(@NonNull MediaSession.ControllerInfo controllerInfo) {
        return librarySession;
    }

    @Override
    public void onDestroy() {
        main.removeCallbacks(tick);
        if (player != null && current != null) report("/Sessions/Playing/Stopped", current, player.getCurrentPosition(), true);
        current = null;
        if (librarySession != null) librarySession.release();
        if (player != null) player.release();
        librarySession = null;
        player = null;
        background.shutdown();
        super.onDestroy();
    }

    private static AutoCatalog.PlayInfo infoOf(@Nullable MediaItem item) {
        if (item == null || item.localConfiguration == null) return null;
        Object tag = item.localConfiguration.tag;
        return tag instanceof AutoCatalog.PlayInfo ? (AutoCatalog.PlayInfo) tag : null;
    }

    /** Tells the server where playback is, so the app can resume from there. */
    private void report(String path, AutoCatalog.PlayInfo info, long positionMs, boolean paused) {
        final AutoSession session = AutoSession.load(this);
        if (session == null || background.isShutdown()) return;
        final long ticks = Math.max(0, positionMs) * TICKS_PER_MS;
        background.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("ItemId", info.itemId);
                body.put("PlaySessionId", info.playSessionId);
                body.put("PositionTicks", ticks);
                body.put("IsPaused", paused);
                body.put("CanSeek", true);
                body.put("PlayMethod", info.triedDirect ? "DirectPlay" : "Transcode");
                new JellyfinApi(session).post(path, body);
            } catch (Exception ignored) {
                // A missed report only costs a slightly stale resume point.
            }
        });
    }

    /** Runs server work off the main thread and hands back a future for it. */
    private <T> ListenableFuture<T> async(Callable<T> work) {
        SettableFuture<T> future = SettableFuture.create();
        background.execute(() -> {
            try {
                future.set(work.call());
            } catch (Throwable error) {
                future.setException(error);
            }
        });
        return future;
    }

    private final class Reporter implements Player.Listener {

        @Override
        public void onPositionDiscontinuity(@NonNull Player.PositionInfo oldPosition, @NonNull Player.PositionInfo newPosition, int reason) {
            // Leaving a title: remember where, before the player forgets.
            if (oldPosition.mediaItemIndex != newPosition.mediaItemIndex) lastPositionMs = oldPosition.positionMs;
        }

        @Override
        public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
            AutoCatalog.PlayInfo next = infoOf(mediaItem);
            if (next == current) return;
            if (current != null) report("/Sessions/Playing/Stopped", current, lastPositionMs, true);
            current = next;
            lastPositionMs = 0;
            if (next != null) report("/Sessions/Playing", next, player.getCurrentPosition(), !player.getPlayWhenReady());
        }

        @Override
        public void onIsPlayingChanged(boolean isPlaying) {
            if (current == null) return;
            lastPositionMs = player.getCurrentPosition();
            report("/Sessions/Playing/Progress", current, lastPositionMs, !isPlaying);
        }

        @Override
        public void onPlaybackStateChanged(int playbackState) {
            if (playbackState != Player.STATE_ENDED || current == null) return;
            long end = current.runtimeMs > 0 ? current.runtimeMs : player.getCurrentPosition();
            report("/Sessions/Playing/Stopped", current, end, true);
            current = null;
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException error) {
            // The converted stream failed: try the file as it is, once.
            MediaItem item = player.getCurrentMediaItem();
            AutoCatalog.PlayInfo info = infoOf(item);
            AutoSession session = AutoSession.load(AutoMediaService.this);
            if (item == null || info == null || info.triedDirect || session == null) return;
            info.triedDirect = true;
            int index = player.getCurrentMediaItemIndex();
            long position = player.getCurrentPosition();
            MediaItem direct = item.buildUpon().setUri(new AutoCatalog(session).directUri(info.itemId)).setMimeType(null).build();
            player.replaceMediaItem(index, direct);
            player.seekTo(index, position);
            player.prepare();
        }
    }

    private final class LibraryCallback implements MediaLibrarySession.Callback {

        @NonNull
        @Override
        public MediaSession.ConnectionResult onConnect(@NonNull MediaSession session, @NonNull MediaSession.ControllerInfo controller) {
            boolean allowed =
                controller.getUid() == Process.myUid() ||
                controller.isTrusted() ||
                TRUSTED_PACKAGES.contains(controller.getPackageName());
            return allowed ? MediaLibrarySession.Callback.super.onConnect(session, controller) : MediaSession.ConnectionResult.reject();
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<MediaItem>> onGetLibraryRoot(
            @NonNull MediaLibrarySession session,
            @NonNull MediaSession.ControllerInfo browser,
            @Nullable LibraryParams params
        ) {
            // Ask the car to show folders as a list and titles as a poster grid.
            Bundle extras = new Bundle();
            extras.putBoolean("android.media.browse.CONTENT_STYLE_SUPPORTED", true);
            extras.putInt("android.media.browse.CONTENT_STYLE_BROWSABLE_HINT", 1);
            extras.putInt("android.media.browse.CONTENT_STYLE_PLAYABLE_HINT", 2);
            LibraryParams rootParams = new LibraryParams.Builder().setExtras(extras).build();
            return Futures.immediateFuture(LibraryResult.ofItem(AutoCatalog.root(), rootParams));
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> onGetChildren(
            @NonNull MediaLibrarySession session,
            @NonNull MediaSession.ControllerInfo browser,
            @NonNull String parentId,
            int page,
            int pageSize,
            @Nullable LibraryParams params
        ) {
            final AutoSession signedIn = AutoSession.load(AutoMediaService.this);
            // Nobody signed in on the phone yet.
            if (signedIn == null) return Futures.immediateFuture(LibraryResult.ofError(LibraryResult.RESULT_ERROR_SESSION_AUTHENTICATION_EXPIRED));
            return async(() -> {
                try {
                    return LibraryResult.ofItemList(new AutoCatalog(signedIn).children(parentId, page, pageSize), params);
                } catch (Exception error) {
                    return LibraryResult.<ImmutableList<MediaItem>>ofError(LibraryResult.RESULT_ERROR_IO);
                }
            });
        }

        @NonNull
        @Override
        public ListenableFuture<LibraryResult<MediaItem>> onGetItem(
            @NonNull MediaLibrarySession session,
            @NonNull MediaSession.ControllerInfo browser,
            @NonNull String mediaId
        ) {
            final AutoSession signedIn = AutoSession.load(AutoMediaService.this);
            if (signedIn == null) return Futures.immediateFuture(LibraryResult.ofError(LibraryResult.RESULT_ERROR_SESSION_AUTHENTICATION_EXPIRED));
            return async(() -> {
                try {
                    MediaItem item = new AutoCatalog(signedIn).item(mediaId);
                    if (item == null) return LibraryResult.<MediaItem>ofError(LibraryResult.RESULT_ERROR_BAD_VALUE);
                    return LibraryResult.ofItem(item, null);
                } catch (Exception error) {
                    return LibraryResult.<MediaItem>ofError(LibraryResult.RESULT_ERROR_IO);
                }
            });
        }

        @NonNull
        @Override
        public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onSetMediaItems(
            @NonNull MediaSession session,
            @NonNull MediaSession.ControllerInfo controller,
            @NonNull List<MediaItem> mediaItems,
            int startIndex,
            long startPositionMs
        ) {
            final AutoSession signedIn = AutoSession.load(AutoMediaService.this);
            if (signedIn == null || mediaItems.isEmpty()) return Futures.immediateFailedFuture(new IllegalStateException("Not signed in"));
            int index = startIndex >= 0 && startIndex < mediaItems.size() ? startIndex : 0;
            final String mediaId = mediaItems.get(index).mediaId;
            return async(() -> {
                AutoCatalog.Queue queue = new AutoCatalog(signedIn).queueFor(mediaId);
                long position = startPositionMs != C.TIME_UNSET && startPositionMs > 0 ? startPositionMs : queue.startPositionMs;
                return new MediaSession.MediaItemsWithStartPosition(queue.items, queue.startIndex, position);
            });
        }

        @NonNull
        @Override
        public ListenableFuture<List<MediaItem>> onAddMediaItems(
            @NonNull MediaSession session,
            @NonNull MediaSession.ControllerInfo controller,
            @NonNull List<MediaItem> mediaItems
        ) {
            final AutoSession signedIn = AutoSession.load(AutoMediaService.this);
            if (signedIn == null) return Futures.immediateFailedFuture(new IllegalStateException("Not signed in"));
            return async(() -> {
                AutoCatalog catalog = new AutoCatalog(signedIn);
                List<MediaItem> resolved = new java.util.ArrayList<>();
                for (MediaItem item : mediaItems) {
                    AutoCatalog.Queue queue = catalog.queueFor(item.mediaId);
                    resolved.add(queue.items.get(queue.startIndex));
                }
                return resolved;
            });
        }
    }
}
