package app.aero.trainer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.GeneralSecurityException;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class KeyVaultTest {

    private static final String SECRET = "{\"intervals\":\"sample-key-é\"}";

    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
    private final File file = new File(context.getNoBackupFilesDir(), "credentials.bin");

    @Before
    @After
    public void empty() throws Exception {
        new KeyVault(context).clear();
    }

    @Test
    public void savesEncryptedAndForgets() throws Exception {
        assertNull(new KeyVault(context).read());
        new KeyVault(context).write(SECRET);
        assertEquals(SECRET, new KeyVault(context).read());
        String stored = new String(Files.readAllBytes(file.toPath()), StandardCharsets.ISO_8859_1);
        assertFalse(stored.contains("sample-key"));
        new KeyVault(context).clear();
        assertNull(new KeyVault(context).read());
        assertFalse(file.exists());
    }

    @Test
    public void damagedFileIsRefusedAndCanBeReplaced() throws Exception {
        new KeyVault(context).write(SECRET);
        byte[] data = Files.readAllBytes(file.toPath());
        data[data.length - 1] ^= 1;
        Files.write(file.toPath(), data);
        assertThrows(GeneralSecurityException.class, () -> new KeyVault(context).read());
        new KeyVault(context).write("again");
        assertEquals("again", new KeyVault(context).read());
    }

    @Test
    public void screensReachTheVault() throws Exception {
        try (AppScreen app = new AppScreen()) {
            app.await("window.aero.save({ intervals: 'sample' }).then(() => window.aero.secrets())" +
                ".then((d) => d.intervals)", "\"sample\"", 30);
            assertEquals("{\"intervals\":\"sample\"}", new KeyVault(context).read());
        }
    }
}
