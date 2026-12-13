package com.novanity.vanitytv;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * What the car service needs to talk to the server: where it is and who is
 * signed in. The web app hands these over after sign-in. The password is
 * never part of this; only the same access token the app itself uses.
 */
final class AutoSession {

    private static final String PREFS = "vanitytv.auto";

    final String serverUrl;
    final String token;
    final String userId;
    final String deviceId;

    private AutoSession(String serverUrl, String token, String userId, String deviceId) {
        this.serverUrl = serverUrl;
        this.token = token;
        this.userId = userId;
        this.deviceId = deviceId;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** The signed-in session, or null when nobody is signed in. */
    static AutoSession load(Context context) {
        SharedPreferences p = prefs(context);
        String server = p.getString("serverUrl", null);
        String token = p.getString("token", null);
        String user = p.getString("userId", null);
        String device = p.getString("deviceId", null);
        if (server == null || token == null || user == null || device == null) return null;
        if (server.isEmpty() || token.isEmpty() || user.isEmpty()) return null;
        return new AutoSession(server.replaceAll("/+$", ""), token, user, device);
    }

    static void save(Context context, String serverUrl, String token, String userId, String deviceId) {
        prefs(context)
            .edit()
            .putString("serverUrl", serverUrl)
            .putString("token", token)
            .putString("userId", userId)
            .putString("deviceId", deviceId)
            .apply();
    }

    static void clear(Context context) {
        prefs(context).edit().clear().apply();
    }
}
