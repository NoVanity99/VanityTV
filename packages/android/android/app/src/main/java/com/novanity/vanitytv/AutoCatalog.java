package com.novanity.vanitytv;

import android.net.Uri;
import android.os.Bundle;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.MimeTypes;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Turns the server's libraries into the folders and titles a car screen
 * shows. Everything here blocks on the network: call it off the main thread.
 *
 * Ids: "root", "continue", "favorites", "libraries", "lib:<id>:<kind>",
 * "series:<id>", "season:<seriesId>:<seasonId>" and "play:<itemId>".
 */
final class AutoCatalog {

    static final String ROOT = "root";
    private static final String CONTINUE = "continue";
    private static final String FAVORITES = "favorites";
    private static final String LIBRARIES = "libraries";
    private static final String PLAY = "play:";
    /** Cars show a handful of tabs at most. */
    private static final int MAX_LIBRARY_TABS = 2;
    private static final int MAX_PAGE = 500;
    private static final long TICKS_PER_MS = 10000;

    /** What the player needs to know about the title it is playing. */
    static final class PlayInfo {
        final String itemId;
        final String playSessionId;
        final long runtimeMs;
        /** Set once the plain file has been tried after the converted stream failed. */
        boolean triedDirect;

        PlayInfo(String itemId, String playSessionId, long runtimeMs) {
            this.itemId = itemId;
            this.playSessionId = playSessionId;
            this.runtimeMs = runtimeMs;
        }
    }

    /** A list of titles to play, where to start in it and from what time. */
    static final class Queue {
        final List<MediaItem> items;
        final int startIndex;
        final long startPositionMs;

        Queue(List<MediaItem> items, int startIndex, long startPositionMs) {
            this.items = items;
            this.startIndex = startIndex;
            this.startPositionMs = startPositionMs;
        }
    }

    private final AutoSession session;
    private final JellyfinApi api;

    AutoCatalog(AutoSession session) {
        this.session = session;
        this.api = new JellyfinApi(session);
    }

    static MediaItem root() {
        return folder(ROOT, "VanityTV", MediaMetadata.MEDIA_TYPE_FOLDER_MIXED);
    }

    static String itemIdOf(String mediaId) {
        return mediaId != null && mediaId.startsWith(PLAY) ? mediaId.substring(PLAY.length()) : null;
    }

    List<MediaItem> children(String parentId, int page, int pageSize) throws IOException, JSONException {
        String user = "userId=" + enc(session.userId);
        if (ROOT.equals(parentId)) return rootChildren();
        if (LIBRARIES.equals(parentId)) return slice(libraries(), page, pageSize);
        if (CONTINUE.equals(parentId)) {
            List<MediaItem> items = map(api.get("/UserItems/Resume?" + user + "&limit=20&mediaTypes=Video"), true);
            items.addAll(map(api.get("/Shows/NextUp?" + user + "&limit=20&enableResumable=false"), true));
            return slice(items, page, pageSize);
        }
        if (FAVORITES.equals(parentId)) {
            String query = "/Items?" + user + "&recursive=true&isFavorite=true&includeItemTypes=Movie,Series&sortBy=SortName&limit=200";
            return slice(map(api.get(query), false), page, pageSize);
        }
        String[] parts = parentId.split(":");
        if (parts.length == 3 && "lib".equals(parts[0])) {
            int size = Math.max(1, Math.min(pageSize, MAX_PAGE));
            // Multiply as long: a car may ask for "everything" with a huge page size.
            long start = (long) Math.max(0, page) * size;
            String kind = "movies".equals(parts[2]) ? "Movie" : "Series";
            String query =
                "/Items?" + user + "&parentId=" + enc(parts[1]) + "&includeItemTypes=" + kind +
                "&recursive=true&sortBy=SortName&sortOrder=Ascending&startIndex=" + start + "&limit=" + size;
            return map(api.get(query), false);
        }
        if (parts.length == 2 && "series".equals(parts[0])) {
            JSONArray seasons = api.get("/Shows/" + enc(parts[1]) + "/Seasons?" + user).optJSONArray("Items");
            List<MediaItem> items = new ArrayList<>();
            for (int i = 0; seasons != null && i < seasons.length(); i++) {
                JSONObject season = seasons.getJSONObject(i);
                String id = "season:" + parts[1] + ":" + season.getString("Id");
                items.add(folder(id, season.optString("Name", "Season"), MediaMetadata.MEDIA_TYPE_TV_SEASON));
            }
            return slice(items, page, pageSize);
        }
        if (parts.length == 3 && "season".equals(parts[0])) return slice(episodes(parts[1], parts[2]), page, pageSize);
        return new ArrayList<>();
    }

    /** One title or folder by id, without its stream address. */
    MediaItem item(String mediaId) throws IOException, JSONException {
        String itemId = itemIdOf(mediaId);
        if (itemId == null) return folder(mediaId, "VanityTV", MediaMetadata.MEDIA_TYPE_FOLDER_MIXED);
        return toMediaItem(fetch(itemId), false, false);
    }

    /**
     * What to play when a title is picked: a movie on its own, or an episode
     * followed by the rest of its season. Starts where the viewer left off.
     */
    Queue queueFor(String mediaId) throws IOException, JSONException {
        String itemId = itemIdOf(mediaId);
        if (itemId == null) throw new IOException("Not playable: " + mediaId);
        JSONObject picked = fetch(itemId);
        JSONObject userData = picked.optJSONObject("UserData");
        long resumeMs = userData == null ? 0 : userData.optLong("PlaybackPositionTicks", 0) / TICKS_PER_MS;

        List<MediaItem> items = new ArrayList<>();
        int startIndex = 0;
        String seriesId = picked.optString("SeriesId", "");
        String seasonId = picked.optString("SeasonId", "");
        if ("Episode".equals(picked.optString("Type")) && !seriesId.isEmpty() && !seasonId.isEmpty()) {
            String query = "/Shows/" + enc(seriesId) + "/Episodes?userId=" + enc(session.userId) + "&seasonId=" + enc(seasonId);
            JSONArray episodes = api.get(query).optJSONArray("Items");
            for (int i = 0; episodes != null && i < episodes.length(); i++) {
                JSONObject episode = episodes.getJSONObject(i);
                if (itemId.equals(episode.optString("Id"))) startIndex = items.size();
                items.add(toMediaItem(episode, true, false));
            }
        }
        boolean found = false;
        for (MediaItem item : items) if (mediaId.equals(item.mediaId)) found = true;
        if (!found) {
            items.clear();
            items.add(toMediaItem(picked, true, false));
            startIndex = 0;
        }
        return new Queue(items, startIndex, resumeMs);
    }

    /** The plain file, for when the server cannot convert the sound. */
    Uri directUri(String itemId) {
        return Uri.parse(session.serverUrl + "/Videos/" + enc(itemId) + "/stream?static=true&deviceId=" + enc(session.deviceId));
    }

    private JSONObject fetch(String itemId) throws IOException, JSONException {
        return api.get("/Items/" + enc(itemId) + "?userId=" + enc(session.userId));
    }

    private List<MediaItem> rootChildren() throws IOException, JSONException {
        List<MediaItem> libraries = libraries();
        List<MediaItem> tabs = new ArrayList<>();
        tabs.add(folder(CONTINUE, "Continue", MediaMetadata.MEDIA_TYPE_FOLDER_MIXED));
        if (libraries.size() <= MAX_LIBRARY_TABS) tabs.addAll(libraries);
        else tabs.add(folder(LIBRARIES, "Libraries", MediaMetadata.MEDIA_TYPE_FOLDER_MIXED));
        tabs.add(folder(FAVORITES, "Favorites", MediaMetadata.MEDIA_TYPE_FOLDER_MIXED));
        return tabs;
    }

    private List<MediaItem> libraries() throws IOException, JSONException {
        JSONArray views = api.get("/UserViews?userId=" + enc(session.userId)).optJSONArray("Items");
        List<MediaItem> items = new ArrayList<>();
        for (int i = 0; views != null && i < views.length(); i++) {
            JSONObject view = views.getJSONObject(i);
            String kind = view.optString("CollectionType");
            if (!"movies".equals(kind) && !"tvshows".equals(kind)) continue;
            int type = "movies".equals(kind) ? MediaMetadata.MEDIA_TYPE_FOLDER_MOVIES : MediaMetadata.MEDIA_TYPE_FOLDER_TV_SHOWS;
            items.add(folder("lib:" + view.getString("Id") + ":" + kind, view.optString("Name", "Library"), type));
        }
        return items;
    }

    private List<MediaItem> episodes(String seriesId, String seasonId) throws IOException, JSONException {
        String query = "/Shows/" + enc(seriesId) + "/Episodes?userId=" + enc(session.userId) + "&seasonId=" + enc(seasonId);
        return map(api.get(query), false);
    }

    private List<MediaItem> map(JSONObject response, boolean showSeries) throws JSONException {
        JSONArray array = response.optJSONArray("Items");
        List<MediaItem> items = new ArrayList<>();
        for (int i = 0; array != null && i < array.length(); i++) {
            MediaItem item = toMediaItem(array.getJSONObject(i), false, showSeries);
            if (item != null) items.add(item);
        }
        return items;
    }

    private static <T> List<T> slice(List<T> all, int page, int pageSize) {
        long from = (long) Math.max(0, page) * Math.max(1, pageSize);
        if (from >= all.size()) return new ArrayList<>();
        long to = Math.min(all.size(), from + Math.max(1, pageSize));
        return new ArrayList<>(all.subList((int) from, (int) to));
    }

    private static MediaItem folder(String id, String title, int mediaType) {
        MediaMetadata metadata = new MediaMetadata.Builder()
            .setTitle(title)
            .setIsBrowsable(true)
            .setIsPlayable(false)
            .setMediaType(mediaType)
            .build();
        return new MediaItem.Builder().setMediaId(id).setMediaMetadata(metadata).build();
    }

    /**
     * @param withStream include the address to play from (only for the player itself)
     * @param showSeries title episodes by their show, for mixed lists like Continue
     */
    private MediaItem toMediaItem(JSONObject json, boolean withStream, boolean showSeries) {
        String id = json.optString("Id", "");
        String type = json.optString("Type", "");
        String name = json.optString("Name", "");
        if (id.isEmpty()) return null;
        JSONObject imageTags = json.optJSONObject("ImageTags");
        boolean hasPoster = imageTags != null && imageTags.has("Primary");

        MediaMetadata.Builder metadata = new MediaMetadata.Builder();
        String mediaId;
        if ("Series".equals(type)) {
            mediaId = "series:" + id;
            metadata.setTitle(name).setIsBrowsable(true).setIsPlayable(false).setMediaType(MediaMetadata.MEDIA_TYPE_TV_SHOW);
            if (hasPoster) metadata.setArtworkUri(poster(id));
        } else if ("Movie".equals(type)) {
            mediaId = PLAY + id;
            int year = json.optInt("ProductionYear", 0);
            metadata.setTitle(name).setIsBrowsable(false).setIsPlayable(true).setMediaType(MediaMetadata.MEDIA_TYPE_MOVIE);
            if (year > 0) metadata.setSubtitle(String.valueOf(year)).setArtist(String.valueOf(year));
            if (hasPoster) metadata.setArtworkUri(poster(id));
        } else if ("Episode".equals(type)) {
            mediaId = PLAY + id;
            String series = json.optString("SeriesName", "");
            String number = episodeNumber(json);
            String numbered = number.isEmpty() ? name : number + " · " + name;
            metadata.setIsBrowsable(false).setIsPlayable(true).setMediaType(MediaMetadata.MEDIA_TYPE_TV_SHOW);
            if (showSeries && !series.isEmpty()) {
                metadata.setTitle(series).setSubtitle(numbered).setArtist(numbered);
            } else {
                metadata.setTitle(numbered);
                if (!series.isEmpty()) metadata.setSubtitle(series).setArtist(series);
            }
            String seriesId = json.optString("SeriesId", "");
            if (json.has("SeriesPrimaryImageTag") && !seriesId.isEmpty()) metadata.setArtworkUri(poster(seriesId));
            else if (hasPoster) metadata.setArtworkUri(poster(id));
        } else {
            return null;
        }

        long runtimeMs = json.optLong("RunTimeTicks", 0) / TICKS_PER_MS;
        metadata.setExtras(progressExtras(json.optJSONObject("UserData")));
        MediaItem.Builder item = new MediaItem.Builder().setMediaId(mediaId).setMediaMetadata(metadata.build());
        if (withStream) {
            String playSessionId = UUID.randomUUID().toString().replace("-", "");
            // Sound only: the server drops the picture and sends stereo AAC in short pieces.
            String url =
                session.serverUrl + "/Audio/" + enc(id) + "/main.m3u8?deviceId=" + enc(session.deviceId) +
                "&audioCodec=aac&segmentContainer=ts&audioBitRate=192000&maxAudioChannels=2&playSessionId=" + playSessionId;
            item.setUri(url).setMimeType(MimeTypes.APPLICATION_M3U8).setTag(new PlayInfo(id, playSessionId, runtimeMs));
        }
        return item.build();
    }

    private static String episodeNumber(JSONObject json) {
        int episode = json.optInt("IndexNumber", -1);
        int season = json.optInt("ParentIndexNumber", -1);
        if (episode < 0) return "";
        return season < 0 ? "E" + episode : "S" + season + ":E" + episode;
    }

    /** Lets the car draw "watched" ticks and progress bars on titles. */
    private static Bundle progressExtras(JSONObject userData) {
        Bundle extras = new Bundle();
        if (userData == null) return extras;
        double percent = userData.optDouble("PlayedPercentage", 0);
        boolean played = userData.optBoolean("Played", false);
        // 0 = not played, 1 = partly played, 2 = fully played.
        int status = played ? 2 : percent > 0 ? 1 : 0;
        extras.putInt("android.media.extra.PLAYBACK_STATUS", status);
        if (status == 1) extras.putDouble("androidx.media.MediaItem.Extras.COMPLETION_PERCENTAGE", Math.min(1.0, percent / 100.0));
        return extras;
    }

    private Uri poster(String itemId) {
        return Uri.parse(session.serverUrl + "/Items/" + enc(itemId) + "/Images/Primary?maxWidth=480&quality=85");
    }

    private static String enc(String value) {
        return Uri.encode(value);
    }
}
