package app.aero.trainer;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class UpdatesTest {
    @Test
    public void updateBridgeChecksMetadataBeforeNetworkOrInstaller() throws Exception {
        try (AppScreen app = new AppScreen()) {
            String bridge = "window.Capacitor.nativePromise.bind(window.Capacitor, 'AeroUpdates')";
            app.await(bridge + "('current', {}).then(v => Boolean(v.version && /^[0-9]+$/.test(v.build)))", "true", 10);
            app.await(bridge + "('download', {tag:'../invalid'}).then(() => false, e => e.message.includes('metadata'))",
                "true", 10);
            app.await(bridge + "('install', {tag:'v9.0.0'}).then(() => false, () => true)", "true", 10);
        }
    }
}
