package app.aero.trainer;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.XmlResourceParser;
import android.hardware.usb.UsbManager;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.xmlpull.v1.XmlPullParser;

/** What Android decides about a USB ANT+ stick. The emulator has none. */
@RunWith(AndroidJUnit4.class)
public class AntUsbTest {

    private static final String PLUGGED_IN = UsbManager.ACTION_USB_DEVICE_ATTACHED;

    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();

    @Test
    public void androidOffersTheAppForBothSticks() throws Exception {
        PackageManager packages = context.getPackageManager();
        Intent intent = new Intent(PLUGGED_IN).setPackage(context.getPackageName());
        ResolveInfo app = packages.resolveActivity(intent, PackageManager.GET_META_DATA);
        StringBuilder sticks = new StringBuilder();
        try (XmlResourceParser xml = app.activityInfo.loadXmlMetaData(packages, PLUGGED_IN)) {
            while (xml.next() != XmlPullParser.END_DOCUMENT)
                if (xml.getEventType() == XmlPullParser.START_TAG && xml.getName().equals("usb-device"))
                    sticks.append(xml.getAttributeValue(null, "vendor-id")).append(':')
                        .append(xml.getAttributeValue(null, "product-id")).append(' ');
        }
        assertEquals("4047:4104 4047:4105 ", sticks.toString());
    }

    /** The page that takes resistance off, on channel 2. */
    private static final byte[] RELEASE = { (byte) 0xA4, 9, 0x4F, 2, 48, -1, -1, -1, -1, -1, -1, 0, 0x2F };

    /** The web app falls silent. The trainer misses the first message and confirms the second. */
    @Test
    public void theGuardReleasesAnAntTrainer() throws Exception {
        List<byte[]> written = new CopyOnWriteArrayList<>();
        BlockingQueue<Boolean> results = new LinkedBlockingQueue<>();
        AntRelease.Port before = AntRelease.port;
        AntRelease.port = new AntRelease.Port() {
            private volatile Consumer<byte[]> listener;

            @Override
            public boolean write(byte[] data) {
                written.add(data);
                // Another channel's success, then this one's result, cut in the middle.
                listener.accept(new byte[] { (byte) 0xA4, 3, 0x40, 1, 1, 5, (byte) 0xE2, (byte) 0xA4, 3, 0x40 });
                listener.accept(written.size() == 1
                    ? new byte[] { 2, 1, 6, (byte) 0xE2 } : new byte[] { 2, 1, 5, (byte) 0xE1 });
                return true;
            }

            @Override
            public void listen(Consumer<byte[]> listener) {
                this.listener = listener;
            }
        };
        try {
            InstrumentationRegistry.getInstrumentation().runOnMainSync(
                () -> new RideGuard(context, results::add).hold("ant:17:1234", RELEASE));
            assertNull("Too early", results.poll(RideGuard.SILENCE_MS - 1500, TimeUnit.MILLISECONDS));
            assertEquals(0, written.size());
            assertEquals(true, results.poll(6, TimeUnit.SECONDS));
            assertEquals(2, written.size());
            assertArrayEquals(RELEASE, written.get(1));
        } finally {
            AntRelease.port = before;
        }
    }

    @Test
    public void pluggingAStickInKeepsTheAppRunning() throws Exception {
        try (AppScreen app = new AppScreen()) {
            app.await("Capacitor.Plugins.AntUsb.find().then((d) => JSON.stringify(d))", "\"{}\"", 20);
            app.await("__aeroService.call('scan', { protocol: 'ant' }).then(() => 'found', (e) => e.message)",
                "\"Scan • Plug in a USB ANT+ stick with a USB OTG adapter, then scan again.\"", 20);

            // An event that comes before the listener is lost. Android handles the calls of a
            // plugin in turn, so the listener is there once find() has answered.
            app.run("window.changes = 0; null");
            app.await("Capacitor.Plugins.AntUsb.addListener('change', () => changes++)" +
                ".then(() => Capacitor.Plugins.AntUsb.find()).then(() => 'listening')", "\"listening\"", 20);
            context.startActivity(new Intent(PLUGGED_IN).setClass(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            // A new page would have no counter.
            app.waitFor("window.changes", "1");
            app.waitFor("document.visibilityState", "\"visible\"");
        }
    }
}
