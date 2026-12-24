package app.aero.trainer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assume.assumeTrue;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Android's own TLS against sync.py on the computer. Skipped where tests/sync_server.py isn't running. */
@RunWith(AndroidJUnit4.class)
public class SyncTest {

    private static final String RESULT = ".then((r) => [r.received, r.sent, r.skipped].join())";
    private static final String MESSAGE = ".then(() => 'no error', (e) => e.message)";

    @Test
    public void syncsOnlyWithTheComputerItPairedWith() throws Exception {
        String host = InstrumentationRegistry.getArguments().getString("computer");
        assumeTrue(host != null);
        try (AppScreen app = new AppScreen()) {
            app.await("aero.sync.pair('" + host + "', '0000-0000-0000')" + MESSAGE, "\"That code isn’t right\"", 60);
            app.await("aero.sync.pair('" + host + "', 'test-code-1234').then((c) => c.host)", "\"" + host + "\"", 30);
            // Nearly an hour of samples, so that the bodies are not tiny.
            String ride =
                "{ samples: Array.from({ length: 3600 }, (_, s) => [1782100000000 + s * 1000, 150 + s % 50, 140, 90, 30])," +
                " workout: null, log: { id: 'from-the-phone', name: 'From the phone', dateLabel: '2026-06-22'," +
                " start: 1782100000000, seconds: 3600 } }";
            app.await("__aeroService.call('record', { action: 'finish', id: 'from-the-phone', data: " + ride + " })", "true", 30);
            app.await("aero.sync.run()" + RESULT, "\"1,1,0\"", 60);
            app.await("aero.sync.run()" + RESULT, "\"0,0,0\"", 30);
            app.await(
                "__aeroService.call('record', { action: 'get', id: 'from-the-computer' }).then((r) => r.samples.length)",
                "3600",
                30
            );

            // Another certificate at the same address. Nothing may reach it.
            app.run("(() => { const c = JSON.parse(localStorage.getItem('aero:sync')); c.good = c.fingerprint;" +
                " c.fingerprint = '0'.repeat(64); localStorage.setItem('aero:sync', JSON.stringify(c)); })()");
            app.await(
                "aero.sync.run()" + MESSAGE,
                "\"This isn’t the paired computer. Disconnect, then pair again.\"",
                30
            );
            app.run("(() => { const c = JSON.parse(localStorage.getItem('aero:sync')); c.fingerprint = c.good;" +
                " localStorage.setItem('aero:sync', JSON.stringify(c)); })()");
            app.await("aero.sync.run()" + RESULT, "\"0,0,0\"", 30);

            app.await("aero.sync.leave().then(() => 'left ' + aero.sync.status())", "\"left null\"", 30);
            assertEquals("null", app.run("localStorage.getItem('aero:sync')"));
            for (String id : new String[] { "from-the-phone", "from-the-computer" })
                app.await("__aeroService.call('record', { action: 'delete', id: '" + id + "' })", "true", 30);
        }
    }
}
