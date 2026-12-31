package app.aero.trainer;

import android.os.Handler;
import android.os.Looper;
import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;

/**
 * Releases an FE-C trainer through the ANT+ stick that the web app opened. The
 * web app prepares the message at each heartbeat, so nothing here has to know
 * the channel or the protocol beyond the stick's answer.
 */
final class AntRelease implements RideGuard.Release {

    /** An open stick. */
    interface Port {
        boolean write(byte[] data);
        /** Also hands every read to this listener, until the next call. */
        void listen(Consumer<byte[]> listener);
    }

    /** The stick that is open now, if any. */
    static volatile Port port;

    private static final int COMPLETED = 5;
    private static final int FAILED = 6;
    private static final long LIMIT_MS = 3000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Consumer<Boolean> result;
    private final Port stick = port;
    private final String completed;
    private final String failed;
    private String heard = "";
    private boolean finished;

    /** The result arrives on the main thread: whether the trainer confirmed the message. */
    AntRelease(byte[] message, Consumer<Boolean> result) {
        this.result = result;
        completed = event(message[3], COMPLETED);
        failed = event(message[3], FAILED);
        main.postDelayed(() -> finish(false), LIMIT_MS);
        if (stick == null) {
            main.post(() -> finish(false));
            return;
        }
        stick.listen((data) -> main.post(() -> hear(data)));
        // A write can take a second, so it stays off the main thread.
        new Thread(() -> {
            if (!stick.write(message)) main.post(() -> finish(false));
        }, "ANT+ release").start();
    }

    /** The stick's report that a message on this channel has arrived, or hasn't. */
    private static String event(byte channel, int code) {
        byte[] bytes = { (byte) 0xA4, 3, 0x40, channel, 1, (byte) code, 0 };
        for (int i = 0; i < 6; i++) bytes[6] ^= bytes[i];
        return new String(bytes, StandardCharsets.ISO_8859_1);
    }

    /** A read can end anywhere in a message, so this keeps them all. */
    private void hear(byte[] data) {
        heard += new String(data, StandardCharsets.ISO_8859_1);
        if (heard.contains(completed)) finish(true);
        else if (heard.contains(failed)) finish(false);
    }

    @Override
    public void cancel() {
        finished = true;
        main.removeCallbacksAndMessages(null);
        if (stick != null) stick.listen(null);
    }

    private void finish(boolean released) {
        if (finished) return;
        cancel();
        result.accept(released);
    }
}
