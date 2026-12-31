package app.aero.trainer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Both orientations, the system bars and Back on a real screen. */
@RunWith(AndroidJUnit4.class)
public class ScreensTest {

    private static final String BUTTON =
        "[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('%s'))";
    private static final String TITLE = "document.querySelector('h1')?.textContent";
    private static final String PLAY = "document.querySelector('.ride-play')?.textContent.trim()";

    /** Controls and tiles of the ride screen that are cut off or outside the display. */
    static final String CUT_OFF = """
        [...document.querySelectorAll('.ride-tile, .ride-power, .ride-chart, .ride-status, .ride button')]
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 ||
              r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
          }).map((e) => e.className + ' ' + e.textContent).join()""";

    @Test
    public void everyTabFitsBothWays() throws Exception {
        try (AppScreen app = new AppScreen()) {
            // A phone set to a large font size.
            app.with((activity) -> activity.getBridge().getWebView().getSettings().setTextZoom(130));
            tabsFit(app, "Devices", "");
            app.space(true);
            try {
                tabsFit(app, "Ship", " in space");
            } finally {
                app.space(false);
            }
        }
    }

    private static void tabsFit(AppScreen app, String last, String space) throws Exception {
        for (boolean landscape : new boolean[] { false, true }) {
            app.turn(landscape);
            for (String tab : new String[] { "Today", "Library", "Calendar", "Plan", last }) {
                String button = "[...document.querySelectorAll('.nav-bar button')]" +
                    ".find((b) => b.textContent.includes('" + tab + "'))";
                app.waitFor("Boolean(" + button + ")", "true");
                app.run(button + ".click()");
                app.waitFor(TITLE, '"' + tab + '"');
                // The Plan tab asks step by step first.
                app.run("document.querySelector('.welcome .icon-button')?.click()");
                app.waitFor("Boolean(document.querySelector('.welcome'))", "false");
                String where = tab + (landscape ? " landscape" : " portrait") + space;
                app.picture(where);
                assertEquals(where + " scrolls sideways", "0",
                    app.run("Math.max(0, document.documentElement.scrollWidth - innerWidth)"));
                assertClearOfSystemBars(app, where, "h1");
                assertClearOfSystemBars(app, where, ".nav-bar button:first-child .nav-pill");
                assertClearOfSystemBars(app, where, ".nav-bar button:last-child .nav-pill");
            }
        }
    }

    @Test
    public void aRideSurvivesTurningAndBack() throws Exception {
        try (AppScreen app = new AppScreen()) {
            app.turn(false);
            app.simulateTrainer();
            assertEquals("false false", rideWindow(app));
            app.run(String.format(BUTTON, "Library") + ".click()");
            app.waitFor("Boolean(" + String.format(BUTTON, "Ride now") + ")", "true");
            app.run(String.format(BUTTON, "Ride now") + ".click()");
            app.answer("Great");
            app.waitFor(PLAY, "\"Start\"");
            waitForRideWindow(app, "true true");
            assertEquals("\"\"", app.run(CUT_OFF));

            // Nothing has started, so Back leaves.
            app.back();
            app.waitFor(TITLE, "\"Library\"");
            waitForRideWindow(app, "false false");

            app.startRide();
            app.picture("Ride portrait");
            app.turn(true);
            app.picture("Ride landscape");
            assertEquals("\"\"", app.run(CUT_OFF));
            assertEquals("\"Pause\"", app.run(PLAY));
            app.turn(false);
            assertEquals("\"Pause\"", app.run(PLAY));
            assertEquals("true", app.run("window.sameApp"));

            // Back opens Quick settings, and the ride goes on. The app must stay in front.
            app.back();
            app.waitFor("document.querySelector('dialog[open]')?.textContent.includes('Workout running')", "true");
            assertEquals("\"Pause\"", app.run(PLAY));
            app.run("[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'Pause').click()");
            app.waitFor("document.querySelector('dialog[open]')?.textContent.includes('Workout paused')", "true");
            assertEquals("\"Resume\"", app.run(PLAY));
            app.picture("Quick settings");
            app.back();
            app.waitFor("document.querySelectorAll('dialog[open]').length", "0");
            assertEquals("\"Resume\"", app.run(PLAY));
            assertEquals("\"Paused\"", app.run("document.querySelector('.ride > .ride-paused b').textContent"));
            app.picture("Paused");
            assertEquals("\"visible\"", app.run("document.visibilityState"));
        }
    }

    /** Whether the screen stays on, and whether the system bars are hidden. */
    private static String rideWindow(AppScreen app) {
        AtomicReference<String> value = new AtomicReference<>();
        app.with((activity) -> {
            int flags = activity.getWindow().getAttributes().flags;
            WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(activity.getWindow().getDecorView());
            value.set(((flags & WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) != 0) + " " +
                !insets.isVisible(WindowInsetsCompat.Type.statusBars()));
        });
        return value.get();
    }

    private static void waitForRideWindow(AppScreen app, String expected) throws Exception {
        for (int i = 0; i < 20 && !expected.equals(rideWindow(app)); i++) Thread.sleep(250);
        assertEquals("screen kept on, bars hidden", expected, rideWindow(app));
    }

    private static void assertClearOfSystemBars(AppScreen app, String where, String element) throws Exception {
        String[] box = app.run("(() => { const r = document.querySelector('" + element + "').getBoundingClientRect()," +
            " d = devicePixelRatio; return [r.left * d, r.top * d, r.right * d, r.bottom * d].join(' '); })()")
            .replace("\"", "").split(" ");
        AtomicBoolean clear = new AtomicBoolean();
        AtomicReference<String> detail = new AtomicReference<>();
        app.with((activity) -> {
            WebView view = activity.getBridge().getWebView();
            int[] at = new int[2];
            view.getLocationInWindow(at);
            Insets bars = ViewCompat.getRootWindowInsets(view).getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            int width = activity.getWindow().getDecorView().getWidth();
            int height = activity.getWindow().getDecorView().getHeight();
            clear.set(at[0] + Float.parseFloat(box[0]) >= bars.left - 1 &&
                at[1] + Float.parseFloat(box[1]) >= bars.top - 1 &&
                at[0] + Float.parseFloat(box[2]) <= width - bars.right + 1 &&
                at[1] + Float.parseFloat(box[3]) <= height - bars.bottom + 1);
            detail.set(String.join(" ", box) + " in " + width + "x" + height + " with " + bars);
        });
        assertTrue(where + ": " + element + " is under a system bar: " + detail.get(), clear.get());
    }
}
