package app.aero.trainer;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;

/** The question about error reports comes by itself, so nothing may wait for its answer: a box of
 * the system stops the page. */
@RunWith(AndroidJUnit4.class)
public class FaultsTest {
    private static final String FORGET = "localStorage.removeItem('aero-faults')";

    @Test
    public void asksWhileThePageGoesOn() throws Exception {
        try (AppScreen app = new AppScreen()) {
            app.restart(FORGET);
            app.waitFor("Boolean(document.querySelector('.nav-bar'))", "true");
            app.run("setTimeout(() => { undefined.steps; }); null\n//# sourceURL=trial.js");
            app.waitFor("document.querySelector('.sheet h2')?.textContent", "\"Send error reports?\"");
            app.picture("Error reports");
            app.await("new Promise((done) => setTimeout(() => done('goes on'), 200))", "\"goes on\"", 10);
            app.back();
            app.waitFor("JSON.parse(localStorage.getItem('aero-faults')).may", "false");
            app.waitFor("document.querySelector('.sheet') === null", "true");
            // The other tests start as on a new device.
            app.restart(FORGET);
        }
    }
}
