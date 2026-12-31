package app.aero.trainer;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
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
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** GitHub distribution only. The web layer cannot supply a URL or an installer path. */
@CapacitorPlugin(name = "AeroUpdates")
public class UpdatesPlugin extends Plugin {
    private static final String BASE = "https://github.com/VirgilOvid/Aero-Build/releases/download/";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AtomicBoolean busy = new AtomicBoolean();
    private volatile boolean cancelled;
    private volatile File ready;
    private volatile String readyTag;

    private boolean riding() {
        return !(getActivity() instanceof MainActivity) || ((MainActivity) getActivity()).riding();
    }

    @PluginMethod
    public void current(PluginCall call) {
        try {
            PackageManager pm = getContext().getPackageManager();
            PackageInfo info = pm.getPackageInfo(getContext().getPackageName(), PackageManager.GET_META_DATA);
            JSObject out = new JSObject();
            out.put("version", info.versionName);
            out.put("build", info.applicationInfo.metaData.getString("app.aero.trainer.build", "build-0").substring(6));
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Unable to read installed version.");
        }
    }

    private Network wifi() throws IOException {
        ConnectivityManager cm = getContext().getSystemService(ConnectivityManager.class);
        Network network = cm.getActiveNetwork();
        NetworkCapabilities caps = network == null ? null : cm.getNetworkCapabilities(network);
        if (caps == null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI))
            throw new IOException("Connect to Wi-Fi or turn off Wi-Fi only.");
        return network;
    }

    private HttpURLConnection open(String tag, Network network) throws IOException {
        URL url = new URL(BASE + tag + "/Aero-Android.apk");
        for (int i = 0; i < 4; i++) {
            String host = url.getHost();
            if (!url.getProtocol().equals("https") || url.getUserInfo() != null ||
                !(host.equals("github.com") || host.equals("release-assets.githubusercontent.com") ||
                  host.equals("objects.githubusercontent.com"))) throw new IOException("Unexpected release host.");
            HttpURLConnection c = (HttpURLConnection) (network == null ? url.openConnection() : network.openConnection(url));
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(25000);
            c.setRequestProperty("Accept-Encoding", "identity");
            int code = c.getResponseCode();
            if (code == 200) return c;
            String next = c.getHeaderField("Location");
            c.disconnect();
            if (code < 300 || code >= 400 || next == null) throw new IOException("Download failed. HTTP " + code);
            url = new URL(url, next);
        }
        throw new IOException("Too many redirects.");
    }

    @SuppressWarnings("deprecation")
    private static Signature[] signers(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.signingInfo.getApkContentsSigners() : info.signatures;
    }

    @SuppressWarnings("deprecation")
    private void verify(File file, String tag) throws IOException, PackageManager.NameNotFoundException {
        PackageManager pm = getContext().getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo installed = pm.getPackageInfo(getContext().getPackageName(), flags);
        PackageInfo next = pm.getPackageArchiveInfo(file.getAbsolutePath(), flags);
        if (next == null || !installed.packageName.equals(next.packageName) ||
            !tag.split("-")[0].equals("v" + next.versionName) ||
            signers(installed).length == 0 || !Arrays.equals(signers(installed), signers(next)))
            throw new IOException("Package identity or signing certificate mismatch.");
        boolean newer = Build.VERSION.SDK_INT >= 28 ? next.getLongVersionCode() > installed.getLongVersionCode()
            : next.versionCode > installed.versionCode;
        if (!newer) throw new IOException("This build is already installed or older.");
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelled = true;
        call.resolve();
    }

    @PluginMethod
    public void download(PluginCall call) {
        String tag = call.getString("tag", "");
        String hash = call.getString("hash", "");
        int size = call.getInt("size", 0);
        if (!tag.matches("v[0-9]+\\.[0-9]+\\.[0-9]+(-build\\.[0-9]+)?") ||
            !hash.matches("[0-9a-f]{64}") || size <= 0 || size > 150000000) {
            call.reject("Invalid release metadata.");
            return;
        }
        if (riding() || !busy.compareAndSet(false, true)) {
            call.reject("Finish your ride or current update first.");
            return;
        }
        cancelled = false;
        ready = null;
        worker.execute(() -> {
            File file = new File(getContext().getCacheDir(), "aero-update.apk");
            HttpURLConnection connection = null;
            try {
                Network network = call.getBoolean("wifi", true) ? wifi() : null;
                connection = open(tag, network);
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                int bytes = 0, last = -1;
                try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(file)) {
                    byte[] buffer = new byte[65536];
                    for (int n; (n = in.read(buffer)) != -1;) {
                        if (cancelled || riding()) throw new IOException("Download cancelled.");
                        bytes += n;
                        if (bytes > size) throw new IOException("Unexpected file size.");
                        digest.update(buffer, 0, n);
                        out.write(buffer, 0, n);
                        int pct = (int)(100L * bytes / size);
                        if (pct != last) {
                            if (network != null && !network.equals(wifi())) throw new IOException("Wi-Fi changed. Retry.");
                            JSObject progress = new JSObject();
                            progress.put("percent", pct);
                            notifyListeners("progress", progress);
                            last = pct;
                        }
                    }
                }
                StringBuilder actual = new StringBuilder();
                for (byte b : digest.digest()) actual.append(String.format("%02x", b & 255));
                if (bytes != size || !hash.equals(actual.toString())) throw new IOException("Checksum verification failed.");
                verify(file, tag);
                if (cancelled || riding()) throw new IOException("Download cancelled.");
                readyTag = tag;
                ready = file;
                call.resolve();
            } catch (Exception e) {
                file.delete();
                call.reject(e instanceof IOException ? e.getMessage() : "Could not verify the update.");
            } finally {
                if (connection != null) connection.disconnect();
                busy.set(false);
            }
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            File file = ready;
            if (riding() || !getActivity().hasWindowFocus() || busy.get()) {
                call.reject("Return to Aero after your ride to install.");
                return;
            }
            if (file == null || !file.isFile() || !call.getString("tag","").equals(readyTag)) {
                call.reject("Download the update again.");
                return;
            }
            try {
                JSObject result = new JSObject();
                boolean allowed = getContext().getPackageManager().canRequestPackageInstalls();
                result.put("permissionNeeded", !allowed);
                if (!allowed) {
                    getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName())));
                } else {
                    Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
                    Intent intent = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    getActivity().startActivity(intent);
                }
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Android could not open the installer. Check installation permissions.");
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        cancelled = true;
        worker.shutdownNow();
    }
}
