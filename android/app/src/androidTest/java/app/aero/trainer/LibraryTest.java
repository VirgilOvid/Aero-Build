package app.aero.trainer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class LibraryTest {

    private static final String LOCAL =
        "__aeroService.call('import-files', {}).then((d) => d.rows.filter((r) => r.name === 'Device test').length)";

    private final Instrumentation device = InstrumentationRegistry.getInstrumentation();
    private final Context context = device.getTargetContext();

    /** The workouts come with the app. */
    @Test
    public void workoutsComeWithTheApp() throws Exception {
        try (AppScreen app = new AppScreen()) {
            String tab = "[...document.querySelectorAll('.nav-bar button')].find((b) => b.textContent === 'Library')";
            String catalog = "localStorage.setItem('aero:profile', JSON.stringify(" +
                "{ ...JSON.parse(localStorage.getItem('aero:profile')), fullCatalog: %s }))";
            app.run(tab + ".click()");
            String shown = "parseInt(document.querySelector('.library .menu-status')?.textContent.replace(/\\D/g, ''))";
            // Base catalog plus style variants and rider-specific generated sessions.
            app.waitFor(shown + " > 298", "true");
            // The large catalog has more than 4,000 files. The same workout is listed once.
            app.restart(String.format(catalog, "true"));
            app.waitFor("Boolean(" + tab + ")", "true");
            app.run(tab + ".click()");
            app.waitFor(shown + " > 3500", "true");
            app.waitFor("performance.getEntriesByType('resource')" +
                ".some((r) => r.name.startsWith(location.origin) && r.name.endsWith('.dat'))", "true");
            app.restart(String.format(catalog, "false"));
        }
    }

    /** Three long rides, together far beyond what localStorage can hold. */
    @Test
    public void ridesStayOnThePhone() throws Exception {
        String each = "Promise.all([1, 2, 3].map((n) => __aeroService.call('record', ";
        try (AppScreen app = new AppScreen()) {
            app.await(each + "{ action: 'finish', id: 'device-test-' + n, data: {" +
                " samples: Array.from({ length: 7200 }, (_, t) => ({ t, note: Math.random() + 'x'.repeat(480) }))," +
                " log: { id: 'device-test-' + n, start: n } } }))).then((d) => d.length)", "3", 60);
        }
        try (AppScreen app = new AppScreen()) {
            app.await(each + "{ action: 'get', id: 'device-test-' + n })))" +
                ".then((d) => d.map((r) => r.samples.length).join())", "\"7200,7200,7200\"", 60);
            app.await(each + "{ action: 'delete', id: 'device-test-' + n }))).then((d) => d.length)", "3", 60);
        }
    }

    @Test
    public void importsAFileFromThePicker() throws Exception {
        File file = new File(context.getCacheDir(), "Device test.mrc");
        Files.write(file.toPath(), ("[COURSE HEADER]\nMINUTES PERCENT\n[END COURSE HEADER]\n" +
            "[COURSE DATA]\n0 50\n5 50\n5 90\n10 90\n[END COURSE DATA]\n").getBytes(StandardCharsets.UTF_8));
        Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
        AtomicReference<Intent> request = new AtomicReference<>();
        // Answers for the system picker, as if the rider chose the file.
        Instrumentation.ActivityMonitor picker = new Instrumentation.ActivityMonitor() {
            @Override
            public Instrumentation.ActivityResult onStartActivity(Intent intent) {
                if (!intent.hasCategory(Intent.CATEGORY_OPENABLE)) return null;
                request.set(intent);
                return new Instrumentation.ActivityResult(Activity.RESULT_OK, new Intent().setData(uri));
            }
        };
        device.addMonitor(picker);
        try (AppScreen app = new AppScreen()) {
            String button = "[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '%s')";
            app.waitFor("Boolean(" + String.format(button, "Library") + ")", "true");
            app.run(String.format(button, "Library") + ".click()");
            app.waitFor("Boolean(" + String.format(button, "Filters") + ")", "true");
            app.run(String.format(button, "Filters") + ".click()");
            String open = "[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Import files'))";
            app.waitFor("Boolean(" + open + ") && !" + open + ".disabled", "true");
            app.tap(open);
            app.waitFor("document.body.innerText.includes('1 new • 1 saved')", "true");
            assertNotNull(request.get());
            // Any other type would grey out ZWO and ERG files.
            assertEquals("*/*", request.get().getType());
            app.await(LOCAL, "1", 30);
            app.await("__aeroService.call('import-files', {}).then((d) => __aeroService.call('import-files'," +
                " { remove: d.rows.find((r) => r.name === 'Device test').id })).then((d) => d.rows.length)", "0", 30);
        } finally {
            device.removeMonitor(picker);
            file.delete();
        }
    }
}
