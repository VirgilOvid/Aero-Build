package app.aero.trainer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.Notification;
import android.app.NotificationManager;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.After;
import org.junit.Test;
import org.junit.runner.RunWith;

/** A ride while another app is on screen, and a web app that hangs. */
@RunWith(AndroidJUnit4.class)
public class BackgroundTest {

    // Android slows a hidden page further after 5 minutes. A ride of 400 seconds passed too.
    private static final int AWAY_SECONDS = 45;
    private static final String PLAY = "document.querySelector('.ride-play')?.textContent.trim()";
    private static final String TIME_LEFT =
        "document.querySelectorAll('.ride-value')[1].textContent.split(':').reduce((a, b) => a * 60 + +b, 0)";

    private final NotificationManager notifications =
        InstrumentationRegistry.getInstrumentation().getTargetContext().getSystemService(NotificationManager.class);

    @After
    public void clear() {
        notifications.cancelAll();
    }

    @Test
    public void aRideShrinksOverOtherApps() throws Exception {
        String small = "document.documentElement.hasAttribute('data-mini')";
        String load = "document.querySelector('[aria-label^=\"Reset intensity\"] b').textContent";
        try (AppScreen app = new AppScreen()) {
            app.simulateTrainer();
            app.startRide();
            AppScreen.shell("input keyevent KEYCODE_HOME");
            app.waitFor(small, "true");
            assertEquals("\"visible\"", app.run("document.visibilityState"));
            app.waitFor("innerWidth < 400", "true");
            assertEquals("nothing is cut off", "\"\"", app.run("""
                [...document.querySelectorAll('.ride-mini, .ride-mini *')].filter((e) => {
                  const r = e.getBoundingClientRect();
                  return e.scrollWidth > e.clientWidth + 1 && e.clientWidth || r.left < -1 || r.top < -1 ||
                    r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
                }).map((e) => e.textContent).join() + (document.elementFromPoint(9, 9).closest('.ride-mini') ? '' : ' covered')"""));
            app.picture("Mini window");
            int before = Integer.parseInt(app.run(TIME_LEFT));
            SystemClock.sleep(6000);
            int ridden = before - Integer.parseInt(app.run(TIME_LEFT));
            assertTrue("rode " + ridden + " seconds", ridden >= 5 && ridden <= 8);

            for (String[] press : new String[][] { { "up", load, "\"105%\"" }, { "down", load, "\"100%\"" },
                { "pause", PLAY, "\"Resume\"" }, { "resume", PLAY, "\"Pause\"" } }) {
                RideService.press(InstrumentationRegistry.getInstrumentation().getTargetContext(), press[0]).send();
                app.waitFor(press[1], press[2]);
                // It goes on when the trainer is released.
                app.waitFor("document.querySelector('.ride-play').disabled", "false");
            }
            AppScreen.shell("am start -n app.aero.trainer/.MainActivity");
            app.waitFor(small, "false");
            app.waitFor("innerHeight > 500", "true");
            assertEquals("\"Pause\"", app.run(PLAY));
            assertEquals("\"\"", app.run(ScreensTest.CUT_OFF));

            app.run("document.querySelector('[aria-label=\"Mini window\"]').click()");
            app.waitFor(small, "true");
            AppScreen.shell("am start -n app.aero.trainer/.MainActivity");
            app.waitFor(small, "false");
        }
    }

    /** Without the small window, which a rider can turn off in Android's settings. */
    @Test
    public void aRideGoesOnBehindOtherApps() throws Exception {
        AppScreen.shell("cmd appops set app.aero.trainer PICTURE_IN_PICTURE ignore");
        try {
            goesOnUnseen();
        } finally {
            AppScreen.shell("cmd appops set app.aero.trainer PICTURE_IN_PICTURE allow");
        }
    }

    private void goesOnUnseen() throws Exception {
        try (AppScreen app = new AppScreen()) {
            app.simulateTrainer();
            app.startRide();
            AppScreen.shell("input keyevent KEYCODE_HOME");
            app.waitFor("document.visibilityState", "\"hidden\"");
            int before = Integer.parseInt(app.run(TIME_LEFT));
            long start = SystemClock.elapsedRealtime();
            SystemClock.sleep(AWAY_SECONDS * 1000L);
            int ridden = before - Integer.parseInt(app.run(TIME_LEFT));
            long away = (SystemClock.elapsedRealtime() - start) / 1000;
            assertEquals("\"Pause\"", app.run(PLAY));
            assertTrue("rode " + ridden + " of " + away + " seconds", ridden >= away * 0.95 - 2 && ridden <= away + 2);
            Notification shown = shown(RideService.PAUSE_LABEL);
            assertTrue(shown.extras.getString(Notification.EXTRA_TITLE).contains(" left"));
            assertTrue(shown.extras.getString(Notification.EXTRA_TEXT).contains("Target"));

            shown.actions[0].actionIntent.send();
            app.waitFor(PLAY, "\"Resume\"");
            AppScreen.shell("am start -n app.aero.trainer/.MainActivity");
            app.waitFor("document.visibilityState", "\"visible\"");
            assertEquals("\"Resume\"", app.run(PLAY));
        }
        for (int i = 0; i < 20 && notifications.getActiveNotifications().length > 0; i++) SystemClock.sleep(250);
        assertEquals("the notification goes with the ride", 0, notifications.getActiveNotifications().length);
    }

    /** The page's last message can arrive after the app has closed. A crash then would cut off the trainer's release. */
    @Test
    public void aLateMessageLeavesAClosedAppAlone() throws Exception {
        AtomicReference<DevicePlugin> device = new AtomicReference<>();
        try (AppScreen app = new AppScreen()) {
            app.simulateTrainer();
            app.startRide();
            app.with((activity) -> device.set((DevicePlugin) activity.getBridge().getPlugin("AeroDevice").getInstance()));
        }
        CountDownLatch answered = new CountDownLatch(1);
        JSObject ride = new JSObject().put("title", "Late").put("text", "Late").put("running", true);
        device.get().status(new PluginCall(null, "AeroDevice", "late", "status", ride) {
            @Override
            public void resolve() {
                answered.countDown();
            }
        });
        assertTrue(answered.await(10, TimeUnit.SECONDS));
        SystemClock.sleep(1000);
        assertEquals("the notification stays away", 0, notifications.getActiveNotifications().length);
    }

    /** There is no trainer here, so the guard can only warn. Heartbeats keep it quiet. */
    @Test
    public void theGuardActsWhenTheWebAppHangs() throws Exception {
        String hold = "Capacitor.Plugins.AeroDevice.hold({ address: '00:11:22:33:44:55' })";
        try (AppScreen app = new AppScreen()) {
            app.run("window.beat = setInterval(() => " + hold + ", 1000); null");
            SystemClock.sleep(RideGuard.SILENCE_MS + 3000);
            assertEquals(0, notifications.getActiveNotifications().length);
            app.run("clearInterval(beat); Capacitor.Plugins.AeroDevice.letGo(); null");
            SystemClock.sleep(RideGuard.SILENCE_MS + 2000);
            assertEquals("nothing to do after a release", 0, notifications.getActiveNotifications().length);

            app.with((activity) -> activity.getBridge().getWebView().evaluateJavascript(
                hold + ".then(() => { for (const end = Date.now() + 70000; Date.now() < end; ); })", null));
            for (int i = 0; i < 140 && notifications.getActiveNotifications().length == 0; i++) SystemClock.sleep(500);
            StatusBarNotification[] warning = notifications.getActiveNotifications();
            assertEquals(1, warning.length);
            assertEquals(RideService.WARNING, warning[0].getId());
        }
    }

    private Notification shown(String action) {
        for (StatusBarNotification n : notifications.getActiveNotifications())
            if (n.getNotification().actions != null && action.contentEquals(n.getNotification().actions[0].title))
                return n.getNotification();
        throw new AssertionError("No ride notification");
    }
}
