package com.novanity.vanitytv;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Lets the web app tell the car service who is signed in. */
@CapacitorPlugin(name = "AutoSession")
public class AutoSessionPlugin extends Plugin {

    @PluginMethod
    public void set(PluginCall call) {
        String serverUrl = call.getString("serverUrl");
        String token = call.getString("token");
        String userId = call.getString("userId");
        String deviceId = call.getString("deviceId");
        if (serverUrl == null || token == null || userId == null || deviceId == null || !serverUrl.matches("(?i)^https?://.*")) {
            call.reject("Bad session");
            return;
        }
        AutoSession.save(getContext(), serverUrl, token, userId, deviceId);
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        AutoSession.clear(getContext());
        call.resolve();
    }
}
