package app.aero.trainer;

import static org.junit.Assert.assertEquals;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;

/** The space game with a ride from this device: it pays, a part can be built, and both stay. */
@RunWith(AndroidJUnit4.class)
public class SpaceTest {

    /** An hour, 40 minutes of it in zone 4. It ended yesterday. */
    private static final String RIDE = """
        (async () => {
          const start = Date.now() - 86400000, day = new Date(start);
          const dateLabel = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
          const samples = Array.from({ length: 3600 }, (_, i) => [start + i * 1000, i < 1200 ? 110 : 185, 140, 90]);
          const workout = { id: 'w', name: 'Threshold', durationMin: 60, zone: 4, tss: 70, ifVal: 0.85,
            intervals: [{ name: 'Easy', durationSec: 1200, pctFtp: 55, zone: 1 }, { name: 'Hard', durationSec: 2400, pctFtp: 92, zone: 4 }] };
          const log = { id: 'space', workoutId: 'w', name: 'Threshold', dateLabel, start, seconds: 3600, tss: 70, avgWatts: 160, ifVal: 0.85, rpe: 6, ftp: 200 };
          await __aeroService.call('record', { action: 'put', id: 'space', data: { samples, workout, log } });
          localStorage.setItem('aero:space', JSON.stringify({ 'week-gift': { at: start, alloy: 100, crystal: 200 } }));
          return 1;
        })()""";
    private static final String TAB = "[...document.querySelectorAll('.nav-bar button')].find((b) => b.textContent.includes('Ship'))";
    private static final String HAS = "[...document.querySelectorAll('.sp-has .sp-num')].map((n) => n.textContent).join(' ')";
    private static final String BUILD = "[...document.querySelectorAll('.space button')].find((b) => b.textContent === 'Build')";

    @Test
    public void aRidePaysAndAPartIsBuilt() throws Exception {
        try (AppScreen app = new AppScreen()) {
            app.await(RIDE, "1", 30);
            try {
                app.space(true);
                app.waitFor("Boolean(" + TAB + ")", "true");
                app.run(TAB + ".click()");
                // 20 minutes of fuel, a seventh of it burnt since, 120 alloy and a third of the week's crystal.
                app.waitFor(HAS + ".replace(/^\\d+/, '')", "\" 220 223\"", 60);
                app.waitFor(BUILD + "?.disabled", "false");
                app.run(BUILD + ".click()");
                app.waitFor(HAS + ".replace(/^\\d+/, '')", "\" 120 133\"");
                app.picture("Ship with boosters");

                app.restart("null");
                app.waitFor("Boolean(" + TAB + ")", "true");
                app.run(TAB + ".click()");
                app.waitFor(HAS + ".replace(/^\\d+/, '')", "\" 120 133\"");
                // The boosters are there, so the page offers the next part.
                assertEquals("true", app.run("'part-plane-engine' in JSON.parse(localStorage.getItem('aero:space'))"));
                assertEquals("\"Wing tanks\"", app.run("document.querySelector('.sp-part h2').textContent"));
            } finally {
                app.await("__aeroService.call('record', { action: 'delete', id: 'space' }).then(() => 1)", "1", 30);
                app.run("localStorage.removeItem('aero:space')");
                app.space(false);
            }
        }
    }

    @Test
    public void theRideScreenFits() throws Exception {
        try (AppScreen app = new AppScreen()) {
            app.space(true);
            try {
                app.turn(false);
                app.simulateTrainer();
                app.startRide();
                app.waitFor("Boolean(document.querySelector('.sp-earning'))", "true");
                app.picture("Ride portrait in space");
                assertEquals("\"\"", app.run(ScreensTest.CUT_OFF));
                app.turn(true);
                app.picture("Ride landscape in space");
                assertEquals("\"\"", app.run(ScreensTest.CUT_OFF));
                app.turn(false);
            } finally {
                app.space(false);
            }
        }
    }
}
