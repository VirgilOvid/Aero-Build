package app.aero.trainer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assume.assumeTrue;

import android.app.Notification;
import android.app.NotificationManager;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Android's own Bluetooth against tests/virtual_trainer.py. Skipped where that isn't running. */
@RunWith(AndroidJUnit4.class)
public class TrainerTest {

    private static final String PLAY = "document.querySelector('.ride-play')?.textContent.trim()";
    private static final String BARS = "document.querySelector('.ride').dataset.bars";
    private static final String ON_TARGET =
        "Math.abs(parseInt(document.querySelector('.ride-watts').textContent) -" +
        " parseInt(document.querySelector('.ride-target b').textContent)) <= 2";

    @Test
    public void ridesInErgAndTheGuardReleasesTheTrainer() throws Exception {
        assumeTrue("virtual".equals(InstrumentationRegistry.getArguments().getString("trainer")));
        try (AppScreen app = new AppScreen()) {
            pair(app);
            SystemClock.sleep(3000);
            app.await("__aeroService.call('status').then((s) => [s.watts, s.rpm, s.kph, s.hr, s.features.erg].join())",
                "\"140,88,31.4,147,true\"", 10);

            app.startRide();
            app.waitFor(ON_TARGET, "true");
            app.picture("Ride with a trainer");

            // The web app hangs in the middle of an interval. Only native code can act now.
            app.with((activity) -> activity.getBridge().getWebView().evaluateJavascript(
                "for (const end = Date.now() + 25000; Date.now() < end; );", null));
            assertEquals("Ride paused: The trainer is released.", notificationAfterHang());

            // Back to life. The ride stays paused until the rider presses Play.
            app.waitFor(PLAY, "\"Resume\"", 40);
            app.waitFor("Math.abs(parseInt(document.querySelector('.ride-watts').textContent) - 140) <= 1", "true");
            app.tap("document.querySelector('.ride-play')");
            app.waitFor(PLAY, "\"Pause\"");
            app.waitFor(ON_TARGET, "true");
            // The buttons rest while riding. The first touch only brings them back.
            app.waitFor(BARS, "\"rest\"");
            app.tap("document.querySelector('.ride-play')");
            app.waitFor(BARS, "\"over\"");
            assertEquals("\"Pause\"", app.run(PLAY));
            app.tap("document.querySelector('.ride-play')");
            app.waitFor(PLAY, "\"Resume\"");
            forget(app);
        }
    }

    /** With Bluetooth off nothing survives of the first app's connections, as when Android ends the app. */
    @Test
    public void sensorsReturnWithoutATapAfterARestart() throws Exception {
        assumeTrue("virtual".equals(InstrumentationRegistry.getArguments().getString("trainer")));
        try {
            try (AppScreen app = new AppScreen()) {
                pair(app);
                app.picture("Sensors connected");
                AppScreen.shell("svc bluetooth disable");
                app.waitFor(sensor("Aero Test Trainer", "Waiting"), "true");
                app.waitFor(sensor("Aero Test Strap", "Waiting"), "true");
            }
            try (AppScreen app = new AppScreen()) {
                openDevices(app);
                app.waitFor("document.body.textContent.includes('Bluetooth is off')", "true");
                app.waitFor(sensor("Aero Test Trainer", "Waiting"), "true");
                app.picture("Sensors remembered");
                AppScreen.shell("svc bluetooth enable");
                app.waitFor(sensor("Aero Test Trainer", "140 W"), "true", 60);
                app.waitFor(sensor("Aero Test Strap", "147 bpm"), "true", 60);
                app.picture("Sensors back");
                forget(app);
            }
        } finally {
            AppScreen.shell("svc bluetooth enable");
        }
    }

    private static void openDevices(AppScreen app) throws Exception {
        String tab = "[...document.querySelectorAll('.nav-bar button')].find((b) => b.textContent.includes('Devices'))";
        app.waitFor("Boolean(" + tab + ")", "true");
        app.run(tab + ".click()");
    }

    /** Whether one row of the sensor list has all these texts. */
    private static String sensor(String... texts) {
        StringBuilder all = new StringBuilder("true");
        for (String text : texts) all.append(" && r.textContent.includes('").append(text).append("')");
        return "[...document.querySelectorAll('button.sensor')].some((r) => " + all + ")";
    }

    /** Both sensors in one live scan. */
    private static void pair(AppScreen app) throws Exception {
        openDevices(app);
        String scan = "[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Scan Bluetooth'))";
        app.waitFor(scan + "?.disabled", "false");
        app.run(scan + ".click()");
        for (String[] device : new String[][] { { "Aero Test Trainer", "140 W" }, { "Aero Test Strap", "147 bpm" } }) {
            String connect = "document.querySelector('[aria-label=\"Connect " + device[0] + "\"]')";
            app.waitFor(connect + "?.disabled", "false", 60);
            app.run(connect + ".click()");
            app.waitFor(sensor(device), "true", 60);
        }
        assertEquals("the scan goes on", "true", app.run("document.body.textContent.includes('Scanning…')"));
    }

    /** Lets go of both, so the next test can find them. The app refuses this until the trainer is released. */
    private static void forget(AppScreen app) throws Exception {
        app.await("(async () => { while ((await __aeroService.call('status')).owner) await new Promise((r) => setTimeout(r, 200));" +
            " for (const kind of ['trainer', 'belt']) await __aeroService.call('connect', { kind, address: '' });" +
            " return Object.keys((await __aeroService.call('status')).wanted).length; })()", "0", 30);
    }

    private static String notificationAfterHang() {
        NotificationManager notifications =
            InstrumentationRegistry.getInstrumentation().getTargetContext().getSystemService(NotificationManager.class);
        String last = "none";
        for (int i = 0; i < 44; i++) {
            SystemClock.sleep(500);
            for (StatusBarNotification n : notifications.getActiveNotifications()) {
                last = n.getNotification().extras.getString(Notification.EXTRA_TITLE) + ": " +
                    n.getNotification().extras.getString(Notification.EXTRA_TEXT);
                if (last.startsWith("Ride paused") || n.getId() == RideService.WARNING) return last;
            }
        }
        return last;
    }
}
