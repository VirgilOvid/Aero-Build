package app.aero.trainer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.cert.X509Certificate;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * The app with a real account server: tests/account-server.mjs on the computer. This build of the app has its
 * address in VITE_ACCOUNT_SERVER. Skipped where the server isn't running.
 */
@RunWith(AndroidJUnit4.class)
public class AccountTest {

    private static final String SHEET = "document.querySelector('.sheet')?.textContent";
    private static final String RIDE = "__aeroService.call('record', { action: 'get', id: 'for-the-account' })";

    /** Only this test trusts the certificate of its server. The app itself trusts what Android does. */
    private static final X509TrustManager ANY = new X509TrustManager() {
        @Override
        public void checkClientTrusted(X509Certificate[] chain, String type) {}

        @Override
        public void checkServerTrusted(X509Certificate[] chain, String type) {}

        @Override
        public X509Certificate[] getAcceptedIssuers() {
            return new X509Certificate[0];
        }
    };

    @Test
    public void createsAnAccountAndCopiesRidesBothWays() throws Exception {
        assumeTrue(InstrumentationRegistry.getArguments().getString("account") != null);
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        File key = new File(context.getNoBackupFilesDir(), "account.bin");
        String email = "phone-" + System.currentTimeMillis() + "@example.com";
        SSLSocketFactory factory = HttpsURLConnection.getDefaultSSLSocketFactory();
        HostnameVerifier verifier = HttpsURLConnection.getDefaultHostnameVerifier();
        try (AppScreen app = new AppScreen()) {
            // Nearly an hour of samples, so that the recording is not tiny.
            String ride =
                "{ samples: Array.from({ length: 3600 }, (_, s) => [1782100000000 + s * 1000, 150 + s % 50, 140, 90, 30])," +
                " workout: { name: 'Söt 🚴' }, log: { id: 'for-the-account', name: 'Söt 🚴', dateLabel: '2026-06-22'," +
                " start: 1782100000000, seconds: 3600 } }";
            app.await("__aeroService.call('record', { action: 'finish', id: 'for-the-account', data: " + ride + " })", "true", 30);
            open(app);
            app.run("[...document.querySelectorAll('.sheet .segments button')].find((b) => b.textContent === 'New').click()");
            app.run(type("Email", email));
            app.run(type("Password", "correct horse battery"));
            app.waitFor(button("Continue") + "?.disabled", "true");
            app.run("document.querySelector('.sheet [role=switch]').click()");
            app.waitFor(button("Continue") + "?.disabled", "false");
            app.picture("Account new");

            // Android doesn't know the certificate. Nothing must get out.
            app.run(button("Continue") + ".click()");
            app.waitFor(SHEET + ".includes('Can’t reach the account')", "true", 30);
            assertFalse(key.exists());

            SSLContext trusting = SSLContext.getInstance("TLS");
            trusting.init(null, new TrustManager[] { ANY }, null);
            HttpsURLConnection.setDefaultSSLSocketFactory(trusting.getSocketFactory());
            HttpsURLConnection.setDefaultHostnameVerifier((host, session) -> true);
            app.run(button("Continue") + ".click()");
            app.waitFor("document.querySelector('.sheet h2')?.textContent", "\"Check email\"", 30);
            app.picture("Account code");
            app.run(type("Code", code()));
            app.waitFor(button("Create account") + ".disabled", "false");
            app.run(button("Create account") + ".click()");
            app.waitFor(SHEET + ".includes('Synced just now')", "true", 30);
            app.picture("Account");
            assertTrue(key.exists());
            assertEquals("true", app.run("!Object.values(localStorage).join().includes('correct horse')"));

            // This phone loses the ride. The account still has it, with every sample.
            app.await("__aeroService.call('record', { action: 'delete', id: 'for-the-account' })", "true", 30);
            String last = "JSON.parse(localStorage.getItem('aero:account')).last";
            app.run("window.before = " + last);
            app.run(button("Sync now") + ".click()");
            app.waitFor(last + " > window.before", "true", 30);
            app.await(RIDE + ".then((r) => [r.samples.length, r.samples[3599][1], r.workout.name, r.log.name].join())", "\"3600,199,Söt 🚴,Söt 🚴\"", 30);

            // Signed in after a restart too.
            app.restart("");
            open(app);
            app.waitFor(SHEET + ".includes('" + email + "') && " + SHEET + ".includes('Synced')", "true", 30);
            app.run("[...document.querySelectorAll('.sheet .menu-row')].find((b) => b.textContent === 'Delete account').click()");
            app.waitFor("document.querySelector('.sheet h2')?.textContent", "\"Delete account\"");
            app.run(type("Password", "correct horse battery"));
            app.waitFor(button("Delete account") + ".disabled", "false");
            app.run(button("Delete account") + ".click()");
            app.waitFor(SHEET + ".includes('I have one')", "true", 30);
            assertFalse(key.exists());
            app.await(RIDE + ".then((r) => r.samples.length)", "3600", 30);
        } finally {
            HttpsURLConnection.setDefaultSSLSocketFactory(factory);
            HttpsURLConnection.setDefaultHostnameVerifier(verifier);
        }
        try (AppScreen app = new AppScreen()) {
            app.await("__aeroService.call('record', { action: 'delete', id: 'for-the-account' })", "true", 30);
            app.restart("localStorage.removeItem('aero:account')");
        }
    }

    /** From the last email that the server sent. */
    private static String code() throws Exception {
        try (InputStream mail = new URL("https://10.0.2.2:8443/mail").openStream()) {
            return new String(mail.readAllBytes(), StandardCharsets.UTF_8).substring(0, 9);
        }
    }

    private static void open(AppScreen app) throws Exception {
        for (String label : new String[] { "Athlete profile", "Settings" }) {
            String element = "document.querySelector('button[aria-label=\"" + label + "\"]')";
            app.waitFor("Boolean(" + element + ")", "true");
            app.run(element + ".click()");
        }
        String row = "[...document.querySelectorAll('main .menu-row')].find((b) => b.textContent.startsWith('Aero account'))";
        app.waitFor("Boolean(" + row + ")", "true");
        app.run(row + ".click()");
        app.waitFor("Boolean(document.querySelector('.sheet'))", "true");
    }

    private static String button(String label) {
        return "[...document.querySelectorAll('.sheet button')].findLast((b) => b.textContent === '" + label + "')";
    }

    /** Fills in a field the way that a keyboard does. */
    private static String type(String label, String text) {
        return "(() => { const input = [...document.querySelectorAll('.sheet label')].find((l) => l.textContent.startsWith('" + label +
            "')).querySelector('input');" +
            " Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '" + text + "');" +
            " input.dispatchEvent(new Event('input', { bubbles: true })); })()";
    }
}
