package app.aero.trainer;

import static org.junit.Assert.assertEquals;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.net.Uri;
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
            app.waitFor(TITLE, "\"Which sport?\"");
            for (boolean landscape : new boolean[] { true, false }) {
                app.turn(landscape);
                app.picture("Setup sport" + (landscape ? " landscape" : " portrait"));
                assertEquals("\"\"", app.run(CUT_OFF));
            }
            // A rider with an account signs in first.
            app.tap("document.querySelector('.welcome .quiet-button')");
            app.waitFor(TITLE, "\"Aero account\"");
            app.picture("Setup account");
            app.back();
            app.waitFor(TITLE, "\"Which sport?\"");
            app.tap("document.querySelector('.welcome .big-button')");
            app.waitFor(TITLE, "\"Rider\"");
            app.tap("document.querySelector('.welcome button.menu-row')");
            app.waitFor(TITLE, "\"Connect Intervals.icu\"");
            app.picture("Setup Intervals");
            app.tap("document.querySelector('.welcome button.menu-row')");
            for (int i = 0; i < 40 && opened.get() == null; i++) Thread.sleep(250);
            assertEquals("https://intervals.icu/settings", String.valueOf(opened.get() == null ? null : opened.get().getData()));
            // The app is still where the rider left it.
            app.waitFor(TITLE, "\"Connect Intervals.icu\"");
            app.back();
            app.waitFor(TITLE, "\"Rider\"");
            app.finishSetup();
        } finally {
            device.removeMonitor(browser);
        }
    }

    /** The browser comes back to the app after the sign-in at Intervals.icu. Here the rider said no. */
    @Test
    public void comesBackFromIntervals() throws Exception {
        String kept = "localStorage.getItem('aero-icu-login')";
        try (AppScreen app = new AppScreen()) {
            app.run("localStorage.setItem('aero-icu-login', JSON.stringify({ app: '1', state: 'trial', verifier: 'x', at: Date.now() }))");
            app.waitFor(kept + " !== null", "true");
            InstrumentationRegistry.getInstrumentation().getTargetContext().startActivity(
                new Intent(Intent.ACTION_VIEW, Uri.parse("app.aero.trainer://intervals?error=access_denied&state=trial"))
                    .addCategory(Intent.CATEGORY_BROWSABLE)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            app.waitFor(kept + " === null", "true");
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
            app.waitFor(TITLE, "\"Which sport?\"");
            app.tap(next);
            app.waitFor(TITLE, "\"Rider\"");
            app.picture("Setup rider");
            assertEquals("\"true \"", app.run(next + ".disabled + ' ' + " + field("Weight") + ".value"));
            app.run("[...document.querySelectorAll('.welcome .segments button')].find((b) => b.textContent === 'Metric').click()");
            app.run(type("Weight", "70"));
            app.run(type("FTP", "240"));
            app.waitFor(next + ".disabled", "false");
            // A rider who doesn't know it after all. The experience gives an estimate.
            app.run(type("FTP", ""));
            app.waitFor(next + ".disabled", "true");
            app.run("(() => { const e = [...document.querySelectorAll('.welcome label')].find((l) => l.textContent.startsWith('Experience')).querySelector('select');" +
                " e.value = 'intermediate'; e.dispatchEvent(new Event('change', { bubbles: true })); })()");
            app.waitFor(next + ".disabled", "false");
            app.picture("Setup estimate");
            app.tap(next);
            app.waitFor(TITLE, "\"Aero account?\"");
            app.tap(other);
            app.waitFor(TITLE, "\"Make a plan?\"");
            for (boolean landscape : new boolean[] { true, false }) {
                app.turn(landscape);
                app.picture("Setup plan" + (landscape ? " landscape" : " portrait"));
                assertEquals("\"\"", app.run(CUT_OFF));
            }
            app.tap(next);
            app.waitFor(TITLE, "\"Goal\"");
            assertEquals("\"70 175 false\"", app.run("(({ weightKg, ftp, saved }) => [weightKg, ftp, !!saved].join(' '))(" + profile + ")"));
            app.tap("document.querySelector('.welcome [aria-label=Close]')");
            // That leads to Today, which asks again until there is an FTP.
            app.waitFor("document.querySelector('h1')?.textContent", "\"Today\"");
            app.waitFor("document.querySelector('main').textContent.includes('175 W, estimated')", "true");
            app.picture("Ramp test");
            // The test starts like every other ride, and there's no trainer here.
            app.run("[...document.querySelectorAll('main .menu-action')].find((b) => b.textContent === 'Ramp test').click()");
            String sheet = "document.querySelector('.sheet')?.textContent";
            app.waitFor(sheet + ".startsWith('Feeling today?') && " + sheet + ".includes('Ramp Test')", "true");
            app.answer("Great");
            app.waitFor("document.querySelector('.ride')?.textContent.includes('Ramp Test')", "true");
            app.back();
            app.waitFor("document.querySelectorAll('.sheet, .ride').length", "0");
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
        String ship = "Boolean(document.querySelector('.nav-bar [data-pad-page=ship]'))";
        String offer = "[...document.querySelectorAll('main .menu-action')].find((b) => b.textContent === 'Turn on')";
        try (AppScreen app = new AppScreen()) {
            // A run that is done, as the first workout. Then Today offers the game.
            app.restart("localStorage.removeItem('aero:space'); const p = JSON.parse(localStorage.getItem('aero:profile'));" +
                " delete p.useSpace; p.welcomed = true; localStorage.setItem('aero:profile', JSON.stringify(p));" +
                " localStorage.setItem('aero:sessions', JSON.stringify({ 'run-1':" +
                " { day: new Date().toLocaleDateString('en-CA'), workout: 'run.easy.30', plan: Date.now(), week: 0, done: true } }))");
            try {
                app.waitFor("Boolean(" + offer + ")", "true");
                app.picture("Space offer");
                assertEquals("false", app.run(ship));
                app.tap(offer);
                app.waitFor(ship, "true");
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
                app.run("['space', 'sessions'].forEach((k) => localStorage.removeItem('aero:' + k))");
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
