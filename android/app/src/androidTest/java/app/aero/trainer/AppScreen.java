package app.aero.trainer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/** The running app, driven from outside through its WebView. */
final class AppScreen implements AutoCloseable {

    /** A trainer that follows its target, so a ride can start without Bluetooth. */
    private static final String TRAINER = """
        (() => {
          const real = __aeroService.call;
          let target = null;
          __aeroService.call = async (op, body = {}) => {
            if (!['status', 'control', 'seek'].includes(op)) return real(op, body);
            if (op === 'control') target = body.watts;
            const watts = target ?? 96;
            return { ...(await real('status', {})), watts, rpm: 88, hr: 147, kph: 31.4, target,
              owner: target != null, devices: { trainer: 'Test trainer' }, wanted: { trainer: 'x' },
              raw: { trainer: { watts, rpm: 88, kph: 31.4 } },
              sources: { watts: 'trainer', rpm: 'trainer', kph: 'trainer' },
              features: { erg: true, grade: true, resistance: true },
              ageMs: {}, powerAgeMs: { trainer: 100 }, powerFrame: null, fitDir: '' };
          };
          window.sameApp = true;
        })()""";

    private final ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class);

    AppScreen() throws Exception {
        // Android's one-time "Viewing full screen" message would take the first Back.
        shell("settings put secure immersive_mode_confirmations confirmed");
        // So would "System UI isn't responding", which a slow emulator can show.
        shell("settings put global hide_error_dialogs 1");
        for (String permission : new String[] { "BLUETOOTH_CONNECT", "BLUETOOTH_SCAN", "POST_NOTIFICATIONS" })
            shell("pm grant app.aero.trainer android.permission." + permission);
        waitFor("typeof window.__aeroService?.call", "\"function\"");
        finishSetup();
    }

    /** The first start asks about the rider and their connections. This one skips it all. */
    void finishSetup() throws Exception {
        String open = "Boolean(document.querySelector('.welcome'))";
        waitFor(open + " || JSON.parse(localStorage.getItem('aero:profile') || '{}').welcomed === true", "true");
        // More than the setup has pages, so that a new one doesn't stop every test.
        // The last button skips a page, but on the first one it's for a rider with an account.
        for (int i = 0; i < 15 && "true".equals(run(open)); i++) {
            run("(document.querySelector('.welcome .sport-row') ? document.querySelector('.welcome .big-button')" +
                " : [...document.querySelectorAll('.welcome-foot button')].at(-1)).click()");
            SystemClock.sleep(300);
        }
        waitFor(open, "false");
    }

    /** Turns the space game on or off, without its guide, and starts the page again. */
    void space(boolean on) throws Exception {
        restart("(() => { const p = JSON.parse(localStorage.getItem('aero:profile')); p.useSpace = " + on +
            "; localStorage.setItem('aero:profile', JSON.stringify(p));" +
            " const book = JSON.parse(localStorage.getItem('aero:space')) ?? {};" +
            " localStorage.setItem('aero:space', JSON.stringify({ 'guide-seen': { at: Date.now() }, ...book })); })()");
        // Ship has the place of Devices.
        waitFor("document.querySelector('.nav-bar > button:last-child')?.dataset.padPage", on ? "\"ship\"" : "\"devices\"");
    }

    /** Starts the page again without the ride that an earlier test may have left
     * unfinished. The app deals with such a ride before anything else. */
    void restart(String script) throws Exception {
        await("__aeroService.call('record', { action: 'delete', id: 'pending' }).then(() => 1)", "1", 30);
        run("window.leaving = true; " + script + "; location.reload()");
        waitFor("typeof window.leaving + ' ' + typeof window.__aeroService?.call", "\"undefined function\"");
    }

    /** The app asks before each ride. */
    void answer(String feeling) throws Exception {
        String button = "[...document.querySelectorAll('.feelings button')].find((b) => b.textContent === '" + feeling + "')";
        waitFor("Boolean(" + button + ")", "true");
        run(button + ".click()");
    }

    @Override
    public void close() {
        app.close();
    }

    /** The value of a script as JSON. */
    String run(String script) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> value = new AtomicReference<>();
        app.onActivity((activity) ->
            activity.getBridge().getWebView().evaluateJavascript(script, (result) -> {
                value.set(result);
                done.countDown();
            })
        );
        done.await(10, TimeUnit.SECONDS);
        return value.get();
    }

    void with(ActivityScenario.ActivityAction<MainActivity> action) {
        app.onActivity(action);
    }

    void simulateTrainer() throws Exception {
        run(TRAINER);
    }

    /** From any tab. */
    void startRide() throws Exception {
        String button = "[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('%s'))";
        String open = "Boolean(document.querySelector('.ride-play'))";
        // A ride that an earlier test left unfinished blocks the next one until it's deleted.
        for (int i = 0; i < 10 && !"true".equals(run(open)); i++) {
            run("window.confirm = () => true; " + String.format(button, "Discard") + "?.click()");
            run(String.format(button, "Library") + ".click()");
            waitFor("Boolean(" + String.format(button, "Ride now") + ")", "true");
            run(String.format(button, "Ride now") + ".click()");
            SystemClock.sleep(500);
            run("document.querySelector('.feelings button')?.click()");
            SystemClock.sleep(1000);
        }
        waitFor("document.querySelector('.ride-play')?.disabled", "false");
        tap("document.querySelector('.ride-play')");
        waitFor("document.querySelector('.ride-play')?.textContent.trim()", "\"Pause\"");
    }

    /** Nothing of the ride is cut off. After 4 seconds its bars slide away, a little past the
     * edge. An input brings them back, so this looks at them in their place. */
    void assertRideFits() throws Exception {
        waitFor("(window.dispatchEvent(new WheelEvent('wheel')), " + ScreensTest.CUT_OFF + ")", "\"\"");
    }

    void turn(boolean landscape) throws Exception {
        with((activity) -> activity.setRequestedOrientation(landscape
            ? ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
            : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT));
        waitFor("matchMedia('(orientation: landscape)').matches", String.valueOf(landscape));
        SystemClock.sleep(700);
    }

    /** The phone's own Back, not a page event. */
    void back() throws Exception {
        AtomicBoolean focused = new AtomicBoolean();
        for (int i = 0; i < 40 && !focused.get(); i++) {
            if (i > 0) SystemClock.sleep(250);
            with((activity) -> focused.set(activity.hasWindowFocus()));
        }
        assertTrue("Another window has the focus: " + shell("dumpsys window displays").replaceAll("(?s).*?(mCurrentFocus=[^\n]*).*", "$1"), focused.get());
        InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
    }

    static String shell(String command) throws Exception {
        ByteArrayOutputStream text = new ByteArrayOutputStream();
        try (InputStream out = new ParcelFileDescriptor.AutoCloseInputStream(
            InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(command))) {
            for (int c = out.read(); c >= 0; c = out.read()) text.write(c);
        }
        return text.toString();
    }

    /** Saved with the test results, so a person can check the real screen. */
    void picture(String name) throws Exception {
        String folder = InstrumentationRegistry.getArguments().getString("additionalTestOutputDir");
        if (folder == null) return;
        Bitmap screen = InstrumentationRegistry.getInstrumentation().getUiAutomation().takeScreenshot();
        try (FileOutputStream file = new FileOutputStream(new File(folder, name + ".png"))) {
            screen.compress(Bitmap.CompressFormat.PNG, 100, file);
        }
    }

    void waitFor(String script, String expected) throws Exception {
        waitFor(script, expected, 30);
    }

    void waitFor(String script, String expected, int seconds) throws Exception {
        String value = null;
        for (long end = SystemClock.elapsedRealtime() + seconds * 1000L; SystemClock.elapsedRealtime() < end; ) {
            value = run(script);
            if (expected.equals(value)) return;
            SystemClock.sleep(500);
        }
        // An open sheet is at the end of the page.
        assertEquals(script + " on " + run("document.body.innerText.replace(/^([^]{300})[^]+([^]{200})$/, '$1 … $2')"),
            expected, value);
    }

    /** Wait for a promise. A rejection becomes its message, so a failed test says why. */
    void await(String promise, String expected, int seconds) throws Exception {
        run("window.testResult = null; (" + promise + ").then((v) => (window.testResult = v)," +
            " (e) => (window.testResult = String(e))); null");
        waitFor("window.testResult", expected, seconds);
    }

    /** A finger tap. The WebView opens the file picker only for a real touch. */
    void tap(String element) throws Exception {
        run(element + ".scrollIntoView({ block: 'center' })");
        SystemClock.sleep(500);
        // A sheet can still be on its way up on a slow phone.
        waitFor("document.getAnimations().some((a) => a.playState === 'running' &&" +
            " a.effect.target?.contains(" + element + ") && a.effect.getComputedTiming().endTime < 1e6)", "false");
        String at = run("(() => { const r = " + element + ".getBoundingClientRect(), d = devicePixelRatio;" +
            " return (r.x + r.width / 2) * d + ' ' + (r.y + r.height / 2) * d; })()");
        String[] point = at.replace("\"", "").split(" ");
        float x = Float.parseFloat(point[0]);
        float y = Float.parseFloat(point[1]);
        long down = SystemClock.uptimeMillis();
        touch(MotionEvent.ACTION_DOWN, down, x, y);
        SystemClock.sleep(80);
        touch(MotionEvent.ACTION_UP, down, x, y);
    }

    private void touch(int action, long down, float x, float y) {
        app.onActivity((activity) -> {
            WebView view = activity.getBridge().getWebView();
            MotionEvent event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, y, 0);
            view.dispatchTouchEvent(event);
            event.recycle();
        });
    }
}
