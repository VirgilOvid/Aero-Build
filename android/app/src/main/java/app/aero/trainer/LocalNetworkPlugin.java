package app.aero.trainer;

import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;
import java.net.InetAddress;
import java.net.URL;
import java.util.Locale;

/**
 * Android 17 blocks servers on the home network until the rider allows Nearby
 * devices. Bluetooth sensors use the same permission group, so most riders have
 * already allowed it and see no question.
 */
@CapacitorPlugin(
    name = "LocalNetwork",
    permissions = @Permission(alias = LocalNetworkPlugin.LAN, strings = "android.permission.ACCESS_LOCAL_NETWORK")
)
public class LocalNetworkPlugin extends Plugin {

    static final String LAN = "lan";

    @PluginMethod
    public void allow(PluginCall call) {
        // Looking up a name can take seconds, and every plugin shares the calling thread.
        new Thread(() -> {
            if (Build.VERSION.SDK_INT < 37 || !isLocal(call.getString("url", ""))) answer(call, true);
            else getActivity().runOnUiThread(() -> requestPermissionForAlias(LAN, call, "answered"));
        }).start();
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        answer(call, getPermissionState(LAN) == PermissionState.GRANTED);
    }

    private static void answer(PluginCall call, boolean granted) {
        call.resolve(new JSObject().put("granted", granted));
    }

    static boolean isLocal(String url) {
        try {
            String host = new URL(url).getHost().toLowerCase(Locale.ROOT);
            if (host.endsWith(".local")) return true;
            for (InetAddress address : InetAddress.getAllByName(host)) {
                byte[] bytes = address.getAddress();
                boolean uniqueLocal = bytes.length == 16 && (bytes[0] & 0xfe) == 0xfc;
                if (address.isSiteLocalAddress() || address.isLinkLocalAddress() || uniqueLocal) return true;
            }
        } catch (IOException e) {
            // Not a usable address. The request itself reports that.
        }
        return false;
    }
}
