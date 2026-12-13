package com.novanity.vanitytv;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/** The few server calls the car service makes. Blocking: call from a background thread. */
final class JellyfinApi {

    private static final int TIMEOUT_MS = 15000;
    /** Only tells the server's device list which client this is. */
    private static final String CLIENT_VERSION = "1.0";

    private final AutoSession session;

    JellyfinApi(AutoSession session) {
        this.session = session;
    }

    /** The header that identifies this app and the signed-in user to the server. */
    static String authorization(AutoSession session) {
        return (
            "MediaBrowser Client=\"VanityTV Car\", Device=\"Android Auto\", DeviceId=\"" +
            session.deviceId.replace("\"", "") +
            "\", Version=\"" +
            CLIENT_VERSION +
            "\", Token=\"" +
            session.token.replace("\"", "") +
            "\""
        );
    }

    JSONObject get(String pathAndQuery) throws IOException, JSONException {
        HttpURLConnection connection = open(pathAndQuery);
        try {
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) throw new IOException("Server answered " + status);
            return new JSONObject(read(connection.getInputStream()));
        } finally {
            connection.disconnect();
        }
    }

    /** Sends a report; the answer does not matter. */
    void post(String path, JSONObject body) throws IOException {
        HttpURLConnection connection = open(path);
        try {
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(bytes);
            }
            connection.getResponseCode();
        } finally {
            connection.disconnect();
        }
    }

    private HttpURLConnection open(String pathAndQuery) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(session.serverUrl + pathAndQuery).openConnection();
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        connection.setRequestProperty("Authorization", authorization(session));
        connection.setRequestProperty("Accept", "application/json");
        return connection;
    }

    private static String read(InputStream in) throws IOException {
        try (InputStream stream = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = stream.read(buffer)) > 0) out.write(buffer, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
