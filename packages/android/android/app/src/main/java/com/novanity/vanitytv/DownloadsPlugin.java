package com.novanity.vanitytv;

import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Saves videos for offline viewing into the app's own storage. The web app
 * decides what to download; this only moves bytes into files.
 */
@CapacitorPlugin(name = "Downloads")
public class DownloadsPlugin extends Plugin {

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, AtomicBoolean> cancelled = new ConcurrentHashMap<>();

    /** App-specific storage: needs no permission and is removed with the app. */
    private File folder() {
        File base = getContext().getExternalFilesDir(null);
        if (base == null) base = getContext().getFilesDir();
        File dir = new File(base, "downloads");
        dir.mkdirs();
        return dir;
    }

    /** File names come from the page; keep them inside the downloads folder. */
    private File fileFor(String fileName) throws IOException {
        if (fileName == null || !fileName.matches("[\\w-]+\\.[A-Za-z0-9]{2,6}")) throw new IOException("Bad file name");
        return new File(folder(), fileName);
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject result = new JSObject();
        result.put("baseUri", Uri.fromFile(folder()).toString() + "/");
        call.resolve(result);
    }

    @PluginMethod
    public void start(PluginCall call) {
        final String id = call.getString("id");
        final String address = call.getString("url");
        final String fileName = call.getString("fileName");
        if (id == null || address == null || !address.matches("(?i)^https?://.*")) {
            call.reject("Bad download request");
            return;
        }
        final AtomicBoolean stop = new AtomicBoolean(false);
        if (cancelled.putIfAbsent(id, stop) != null) {
            call.reject("Already downloading");
            return;
        }
        executor.execute(() -> {
            File partial = null;
            HttpURLConnection connection = null;
            try {
                File file = fileFor(fileName);
                partial = new File(file.getPath() + ".part");
                connection = (HttpURLConnection) new URL(address).openConnection();
                connection.setConnectTimeout(20000);
                connection.setReadTimeout(60000);
                int status = connection.getResponseCode();
                if (status < 200 || status >= 300) throw new IOException("The server answered " + status + ".");
                long total = connection.getContentLengthLong();
                long received = 0;
                long last = 0;
                byte[] buffer = new byte[256 * 1024];
                try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(partial)) {
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        if (stop.get()) throw new IOException("Cancelled");
                        out.write(buffer, 0, read);
                        received += read;
                        long now = System.currentTimeMillis();
                        if (now - last >= 500) {
                            last = now;
                            JSObject progress = new JSObject();
                            progress.put("id", id);
                            progress.put("received", received);
                            progress.put("total", total);
                            notifyListeners("progress", progress);
                        }
                    }
                }
                if (total > 0 && received != total) throw new IOException("The download was cut short.");
                if (received == 0) throw new IOException("The server sent an empty file.");
                if (file.exists()) file.delete();
                if (!partial.renameTo(file)) throw new IOException("The file could not be saved.");
                JSObject result = new JSObject();
                result.put("bytes", received);
                call.resolve(result);
            } catch (Exception error) {
                if (partial != null) partial.delete();
                String message = error.getMessage();
                if (message != null && message.contains("ENOSPC")) message = "This device is out of storage space.";
                call.reject(message != null ? message : "The download failed.");
            } finally {
                if (connection != null) connection.disconnect();
                cancelled.remove(id);
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        AtomicBoolean stop = cancelled.get(call.getString("id", ""));
        if (stop != null) stop.set(true);
        call.resolve();
    }

    @PluginMethod
    public void remove(PluginCall call) {
        try {
            File file = fileFor(call.getString("fileName"));
            file.delete();
            new File(file.getPath() + ".part").delete();
            call.resolve();
        } catch (IOException error) {
            call.reject(error.getMessage());
        }
    }
}
