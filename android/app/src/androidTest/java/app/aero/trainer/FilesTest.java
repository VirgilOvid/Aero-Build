package app.aero.trainer;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.zip.GZIPInputStream;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Files that leave the app and come back. Stands in for the share sheet and the system picker. */
@RunWith(AndroidJUnit4.class)
public class FilesTest {

    private static final String BUTTON =
        "[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('%s'))";

    private final Instrumentation device = InstrumentationRegistry.getInstrumentation();
    private final Context context = device.getTargetContext();
    private final File exports = new File(context.getCacheDir(), "exports");
    private final File chosen = new File(context.getCacheDir(), "Chosen by the rider");

    /** The place the rider picks, or null when the rider goes back. */
    private volatile Uri answer = uri(chosen);
    private volatile Intent request;
    private final Instrumentation.ActivityMonitor screens = new Instrumentation.ActivityMonitor() {
        @Override
        public Instrumentation.ActivityResult onStartActivity(Intent intent) {
            if (!Intent.ACTION_CHOOSER.equals(intent.getAction()) && !intent.hasCategory(Intent.CATEGORY_OPENABLE)) {
                return null;
            }
            request = intent;
            return answer == null
                ? new Instrumentation.ActivityResult(Activity.RESULT_CANCELED, null)
                : new Instrumentation.ActivityResult(Activity.RESULT_OK, new Intent().setData(answer));
        }
    };

    @Before
    public void start() {
        device.addMonitor(screens);
    }

    @After
    public void stop() {
        device.removeMonitor(screens);
        chosen.delete();
    }

    @Test
    public void sharesAndSaves() throws Exception {
        // Longer than one piece, so this also proves the order of the pieces.
        byte[] data = new byte[1_000_000];
        for (int i = 0; i < data.length; i++) data[i] = (byte) ((i * 31) % 251);
        String name = "'Device test.fit'";
        String export = "window.aero.exportFile(" + name +
            ", new Uint8Array(1000000).map((_, i) => (i * 31) % 251)).then(() => 'written')";
        String save = "window.aero.saveFile(" + name + ").then((r) => r.saved)";
        exports.mkdirs();
        File old = new File(exports, "Old.fit");
        Files.write(old.toPath(), data);
        assertTrue(old.setLastModified(System.currentTimeMillis() - 2 * 60 * 60 * 1000));

        try (AppScreen app = new AppScreen()) {
            app.await(export, "\"written\"", 30);
            assertFalse("An old export stayed behind", old.exists());

            app.await("window.aero.shareFile(" + name + ").then(() => 'shared')", "\"shared\"", 30);
            assertEquals(Intent.ACTION_CHOOSER, request.getAction());
            Intent send = request.getParcelableExtra(Intent.EXTRA_INTENT);
            assertEquals(Intent.ACTION_SEND, send.getAction());
            assertEquals("application/octet-stream", send.getType());
            Uri shared = send.getParcelableExtra(Intent.EXTRA_STREAM);
            assertArrayEquals(data, read(context.getContentResolver().openInputStream(shared)));
            // Without these the other app sees the file's name but can't open it.
            assertEquals(shared, request.getClipData().getItemAt(0).getUri());
            assertNotEquals(0, request.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION);

            // The rider goes back. The file is still there for another try.
            answer = null;
            app.await(save, "false", 30);
            answer = Uri.parse(uri(chosen) + "/no/such/folder");
            app.await(save, "\"Error: Could not save the file there. Choose another place.\"", 30);

            answer = uri(chosen);
            app.await(save, "true", 30);
            assertEquals(Intent.ACTION_CREATE_DOCUMENT, request.getAction());
            assertEquals("Device test.fit", request.getStringExtra(Intent.EXTRA_TITLE));
            assertArrayEquals(data, Files.readAllBytes(chosen.toPath()));
            assertFalse(new File(exports, "Device test.fit").exists());
        }
    }

    /** Through the buttons, with the WebView's own compression and file reading. */
    @Test
    public void restoresABackup() throws Exception {
        String ride = "{ samples: Array.from({ length: 7200 }, (_, t) => [1700000000000 + t * 1000, 200 + t % 9," +
            " 140, 88, 31.4, 200, 100, { mode: 'erg' }]), workout: { name: 'Device test' }, log: { id: 'device-test'," +
            " name: 'Device test', dateLabel: '2023-11-14', start: 1700000000000, seconds: 7200, tss: 90, rpe: 5 } }";
        String record = "__aeroService.call('record', { id: 'device-test', action: ";
        try (AppScreen app = new AppScreen()) {
            app.await(record + "'finish', data: " + ride + " })", "true", 30);
            app.await("window.aero.save({ intervals: 'sample-key' })", "true", 30);
            openSettings(app);
            app.run(String.format(BUTTON, "Back up") + ".click()");
            String save = "[...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === 'Save')";
            app.waitFor("Boolean(" + save + ")", "true");
            app.picture("Backup ready");
            app.run(save + ".click()");
            app.waitFor("document.body.innerText.includes('Saved Aero-backup-')", "true");
            String text = new String(read(new GZIPInputStream(new FileInputStream(chosen))), StandardCharsets.UTF_8);
            assertTrue(text.contains("\"device-test\""));
            assertFalse("An API key is in the backup", text.contains("sample-key"));

            app.await("window.aero.save(null)", "true", 30);
            app.await(record + "'delete' })", "true", 30);
            // The message can cover the button.
            app.waitFor("document.querySelector('.app-toast') === null", "true");
            app.tap(String.format(BUTTON, "Restore"));
            app.waitFor("document.querySelector('.sheet')?.innerText.replace(/\\s+/g, ' ').includes('New rides 1')", "true");
            app.picture("Restore");
            app.run("document.querySelector('.sheet-foot button').click()");
            app.waitFor("document.body.innerText.includes('Restored 1 ride')", "true");
            app.await(record + "'get' }).then((d) => JSON.stringify(d) === JSON.stringify(" + ride + "))", "true", 30);
            app.await(record + "'delete' })", "true", 30);
        }
    }

    private static void openSettings(AppScreen app) throws Exception {
        for (String label : new String[] { "Athlete profile", "Settings" }) {
            String button = "document.querySelector('button[aria-label=\"" + label + "\"]')";
            app.waitFor("Boolean(" + button + ")", "true");
            app.run(button + ".click()");
        }
        app.waitFor("Boolean(" + String.format(BUTTON, "Back up") + ")", "true");
    }

    private Uri uri(File file) {
        return FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
    }

    private static byte[] read(InputStream in) throws Exception {
        try (in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[8192];
            for (int n = in.read(part); n >= 0; n = in.read(part)) out.write(part, 0, n);
            return out.toByteArray();
        }
    }
}
