package app.aero.trainer;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.os.SystemClock;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    volatile boolean ready;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        registerPlugin(KeyVaultPlugin.class);
        registerPlugin(DevicePlugin.class);
        registerPlugin(LocalNetworkPlugin.class);
        registerPlugin(FilesPlugin.class);
        registerPlugin(UpdatesPlugin.class);
        registerPlugin(AntUsbPlugin.class);
        registerPlugin(LanPlugin.class);
        super.onCreate(savedInstanceState);
        SystemBarStyle dark = SystemBarStyle.dark(Color.TRANSPARENT);
        EdgeToEdge.enable(this, dark, dark);
        // Until the first screen is drawn, but never forever if the web app fails.
        long limit = SystemClock.uptimeMillis() + 5000;
        splash.setKeepOnScreenCondition(() -> !ready && SystemClock.uptimeMillis() < limit);
    }

    boolean riding() { return device().isRiding(); }

    private DevicePlugin device() {
        return (DevicePlugin) getBridge().getPlugin("AeroDevice").getInstance();
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        device().leaving();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean small, Configuration config) {
        super.onPictureInPictureModeChanged(small, config);
        device().small(small);
    }
}
