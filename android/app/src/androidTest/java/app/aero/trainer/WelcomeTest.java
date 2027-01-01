package app.aero.trainer;

import static org.junit.Assert.assertEquals;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

/** The setup on first start, and the question before a ride. */
@RunWith(AndroidJUnit4.class)
public class WelcomeTest {

    private static final String TITLE = "document.querySelector('.welcome h2')?.textContent";

    /** Buttons that are cut off or outside the display. */
    private static final String CUT_OFF = """
        [...document.querySelectorAll('.welcome button, .welcome input, .sheet button')].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.left < 0 || r.right > innerWidth + 1 || r.top < 0 || r.bottom > innerHeight + 1;
        }).map((e) => e.textContent).join()""";

    @Test
    public void setsUpAConnection() throws Exception {
        AtomicReference<Intent> opened = new AtomicReference<>();
        // Stands in for the browser.
        Instrumentation.ActivityMonitor browser = new Instrumentation.ActivityMonitor() {
            @Override
            public Instrumentation.ActivityResult onStartActivity(Intent intent) {
                if (!Intent.ACTION_VIEW.equals(intent.getAction())) return null;
                opened.set(intent);
                return new Instrumentation.ActivityResult(Activity.RESULT_OK, null);
            }
        };
        Instrumentation device = InstrumentationRegistry.getInstrumentation();
        device.addMonitor(browser);
        try (AppScreen app = new AppScreen()) {
            app.restart("const p = JSON.parse(localStorage.getItem('aero:profile')); delete p.welcomed;" +
                " localStorage.setItem('aero:profile', JSON.stringify(p))");
            app.waitFor(TITLE, "\"Aero account?\"");
            app.tap("document.querySelector('.welcome .big-button')");
            app.waitFor(TITLE, "\"Aero account\"");
            app.picture("Setup account");
            app.tap("document.querySelector('.welcome .quiet-button')");
            app.waitFor(TITLE, "\"Intervals.icu?\"");
            for (boolean landscape : new boolean[] { true, false }) {
                app.turn(landscape);
                app.picture("Setup" + (landscape ? " landscape" : " portrait"));
                assertEquals("\"\"", app.run(CUT_OFF));
            }
            app.tap("document.querySelector('.welcome .big-button')");
            app.waitFor(TITLE, "\"Connect Intervals.icu\"");
            app.picture("Setup Intervals");
            app.tap("document.querySelector('.welcome button.menu-row')");
            for (int i = 0; i < 40 && opened.get() == null; i++) Thread.sleep(250);
            assertEquals("https://intervals.icu/settings", String.valueOf(opened.get() == null ? null : opened.get().getData()));
            // The app is still where the rider left it.
            app.waitFor(TITLE, "\"Connect Intervals.icu\"");
            app.back();
            app.waitFor(TITLE, "\"Intervals.icu?\"");
            app.finishSetup();
            assertEquals("\"false false\"", app.run(
                "(() => { const p = JSON.parse(localStorage.getItem('aero:profile')); return p.useIntervals + ' ' + p.useAi; })()"));
        } finally {
            device.removeMonitor(browser);
        }
    }

    @Test
    public void asksAboutTheRider() throws Exception {
        String profile = "JSON.parse(localStorage.getItem('aero:profile'))";
        String next = "document.querySelector('.welcome .big-button')";
        String other = "document.querySelector('.welcome .quiet-button')";
        try (AppScreen app = new AppScreen()) {
            app.turn(false);
            app.restart("localStorage.removeItem('aero:profile')");
            app.waitFor(TITLE, "\"Aero account?\"");
            app.tap(other);
            app.waitFor(TITLE, "\"Intervals.icu?\"");
            app.tap(other);
            app.waitFor(TITLE, "\"Which sport?\"");
            app.picture("Setup sport");
            app.tap(next);
            app.waitFor(TITLE, "\"Rider\"");
            app.picture("Setup rider");
            assertEquals("\"true \"", app.run(next + ".disabled + ' ' + " + field("Weight") + ".value"));
            app.run("[...document.querySelectorAll('.welcome .segments button')].find((b) => b.textContent === 'Metric').click()");
            app.run(type("Weight", "70"));
            app.waitFor(next + ".disabled", "false");
            app.tap(next);
            app.waitFor(TITLE, "\"FTP\"");
            assertEquals("true", app.run(next + ".disabled"));
            app.run(type("FTP", "240"));
            app.waitFor(next + ".disabled", "false");
            app.picture("Setup FTP");
            // A rider who doesn't know it after all.
            app.run(type("FTP", ""));
            app.tap(other);
            app.waitFor(TITLE, "\"AI coach?\"");
            app.tap(other);
            app.waitFor(TITLE, "\"Space game?\"");
            app.tap(other);
            app.waitFor(TITLE, "\"Ramp test\"");
            for (boolean landscape : new boolean[] { true, false }) {
                app.turn(landscape);
                app.picture("Setup ramp test" + (landscape ? " landscape" : " portrait"));
                assertEquals("\"\"", app.run(CUT_OFF));
            }
            app.tap(next);
            // The test starts like every other ride, and there's no trainer here.
            String sheet = "document.querySelector('.sheet')?.textContent";
            app.waitFor(sheet + ".startsWith('Feeling today?') && " + sheet + ".includes('Ramp Test')", "true");
            app.answer("Great");
            app.waitFor("document.querySelector('.ride')?.textContent.includes('Ramp Test')", "true");
            app.back();
            app.waitFor("document.querySelectorAll('.sheet, .ride').length", "0");
            assertEquals("\"70 175 false\"", app.run("(({ weightKg, ftp, saved }) => [weightKg, ftp, saved].join(' '))(" + profile + ")"));
            // Today asks again until there is an FTP.
            app.run("[...document.querySelectorAll('.nav-bar button')].find((b) => b.textContent.includes('Today')).click()");
            app.waitFor("document.querySelector('main').textContent.includes('175 W, estimated')", "true");
            app.picture("Ramp test");
            app.run("[...document.querySelectorAll('main .menu-action')].find((b) => b.textContent === 'Keep 175 W').click()");
            app.waitFor(profile + ".saved", "true");
        }
    }

    private static String field(String label) {
        return "[...document.querySelectorAll('.welcome label')].find((l) => l.textContent.startsWith('" + label + "')).querySelector('input')";
    }

    /** Fills in a field the way that a keyboard does. */
    private static String type(String label, String text) {
        return "(() => { const input = " + field(label) + ";" +
            " Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '" + text + "');" +
            " input.dispatchEvent(new Event('input', { bubbles: true })); })()";
    }

    @Test
    public void theSpaceGameExplainsItself() throws Exception {
        String next = "document.querySelector('.welcome .big-button')";
        String other = "document.querySelector('.welcome .quiet-button')";
        String ship = "Boolean(document.querySelector('.nav-bar [data-pad-page=ship]'))";
        try (AppScreen app = new AppScreen()) {
            app.restart("localStorage.removeItem('aero:space'); const p = JSON.parse(localStorage.getItem('aero:profile'));" +
                " delete p.welcomed; delete p.useSpace; p.saved = true; localStorage.setItem('aero:profile', JSON.stringify(p))");
            app.waitFor(TITLE, "\"Aero account?\"");
            // The rider is known, so those pages only go on.
            String known = "['Which sport?', 'Rider', 'FTP'].includes(" + TITLE + ")";
            for (int i = 0; i < 7 && !"\"Space game?\"".equals(app.run(TITLE)); i++) {
                app.run("(" + known + " ? " + next + " : " + other + ").click()");
                Thread.sleep(300);
            }
            try {
                fits(app, "Space game?");
                assertEquals("false", app.run(ship));
                app.tap(next);
                app.waitFor(TITLE, "\"The game is on\"");
                assertEquals("true", app.run(ship));
                app.tap(next);
                app.waitFor(TITLE, "\"All set\"");
                app.tap(next);
                for (String title : new String[] { "The ship", "An hour of training", "Full weeks" }) {
                    fits(app, title);
                    app.tap(next);
                }
                // It depends on whether another test left a ride.
                app.waitFor("['Ready to launch', 'On the way'].includes(" + TITLE + ")", "true");
                String last = app.run(TITLE).replace("\"", "");
                fits(app, last);
                app.back();
                app.waitFor(TITLE, "\"Full weeks\"");
                app.tap(next);
                app.waitFor(TITLE, '"' + last + '"');
                app.tap(next);
                app.waitFor("document.querySelector('h1')?.textContent", "\"Ship\"");
                // Only once.
                app.restart("null");
                app.waitFor("Boolean(document.querySelector('.nav-bar'))", "true");
                Thread.sleep(1500);
                assertEquals("0", app.run("document.querySelectorAll('.welcome').length"));
            } finally {
                app.space(false);
                app.run("localStorage.removeItem('aero:space')");
            }
        }
    }

    /** This page has all its buttons in view, both ways. */
    private static void fits(AppScreen app, String title) throws Exception {
        app.waitFor(TITLE, '"' + title + '"');
        for (boolean landscape : new boolean[] { true, false }) {
            app.turn(landscape);
            app.picture(title.replace("?", "") + (landscape ? " landscape" : " portrait"));
            assertEquals(title, "\"\"", app.run(CUT_OFF));
        }
    }

    @Test
    public void asksBeforeARide() throws Exception {
        String sheet = "document.querySelector('.sheet')?.textContent";
        try (AppScreen app = new AppScreen()) {
            app.turn(false);
            app.restart("");
            app.waitFor("Boolean(document.querySelector('.today-start'))", "true");
            app.tap("document.querySelector('.today-start')");
            app.waitFor(sheet + ".startsWith('Feeling today?')", "true");
            app.back();
            app.waitFor("document.querySelectorAll('.sheet, .ride').length", "0");
            app.tap("document.querySelector('.today-start')");
            app.answer("Tired");
            app.waitFor(sheet + ".includes('Ride at 90%')", "true");
            app.picture("Tired");
            app.run("[...document.querySelectorAll('.sheet .menu-row')].find((b) => b.textContent.startsWith('Ride at')).click()");
            app.waitFor("document.querySelector('.ride')?.textContent.includes('90%')", "true");
            app.back();
            app.waitFor("Boolean(document.querySelector('.ride'))", "false");
        }
    }
}
