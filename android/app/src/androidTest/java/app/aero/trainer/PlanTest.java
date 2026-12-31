package app.aero.trainer;

import static org.junit.Assert.assertEquals;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;

/** The setup of a training plan, with real taps and the phone's own Back. */
@RunWith(AndroidJUnit4.class)
public class PlanTest {
    private static final String TITLE = "document.querySelector('.welcome h2')?.textContent";
    private static final String NEXT = "document.querySelector('.welcome .big-button')";
    private static final String CLEAR = "['plans', 'planMeta'].forEach((k) => localStorage.removeItem('aero:' + k))";
    /** Weekdays with a planned ride, from Sunday, and the longest ride. */
    private static final String PLANNED = "(() => { const plans = JSON.parse(localStorage.getItem('aero:plans') || '{}');" +
        " return [...new Set(Object.keys(plans).map((d) => new Date(d + 'T12:00').getDay()))].sort().join(); })()";

    private static String day(String name) {
        return "document.querySelector('.welcome .day-picks [aria-label=\"" + name + "\"]')";
    }

    @Test
    public void asksForDaysAndLimits() throws Exception {
        try (AppScreen app = new AppScreen()) {
            app.turn(false);
            app.restart(CLEAR);
            String tab = "[...document.querySelectorAll('.nav-bar button')].find((b) => b.textContent.includes('Plan'))";
            app.waitFor("Boolean(" + tab + ")", "true");
            app.tap(tab);
            app.waitFor(TITLE, "\"Goal\"");
            app.picture("Plan goal");
            // The X leaves from any step, to where the rider was before.
            app.tap(NEXT);
            app.waitFor(TITLE, "\"Days\"");
            app.tap("document.querySelector('.welcome [aria-label=Close]')");
            app.waitFor("Boolean(document.querySelector('.welcome'))", "false");
            app.tap(tab);
            app.waitFor(TITLE, "\"Goal\"");
            app.tap(NEXT);
            app.waitFor(TITLE, "\"Days\"");
            // Back goes one step, and does not leave the tab.
            app.back();
            app.waitFor(TITLE, "\"Goal\"");
            app.tap(NEXT);
            app.waitFor(TITLE, "\"Days\"");
            app.tap(day("Sun"));
            app.tap(day("Fri"));
            app.waitFor("document.querySelectorAll('.welcome input[type=range]').length", "4");
            app.picture("Plan days");
            // The time of a week has one slider, and its own days for long rides.
            String per = "[...document.querySelectorAll('.welcome .segments button')].find((b) => b.textContent === '";
            app.tap(per + "Week')");
            app.waitFor("document.querySelectorAll('.welcome input[type=range]').length", "1");
            app.waitFor("document.querySelectorAll('.welcome .day-picks').length", "2");
            app.picture("Plan week");
            app.tap(per + "Day')");
            app.waitFor("document.querySelectorAll('.welcome input[type=range]').length", "4");
            app.tap(NEXT);
            app.waitFor(TITLE, "\"Fitness\"");
            app.tap(NEXT);
            app.waitFor(TITLE, "\"Plan\"");
            app.picture("Plan review");
            app.tap(NEXT);
            app.waitFor("document.querySelector('h1')?.textContent", "\"Calendar\"");
            assertEquals("\"2,4,5,6\"", app.run(PLANNED));
            app.restart(CLEAR); // Other tests start without a plan.
        }
    }
}
