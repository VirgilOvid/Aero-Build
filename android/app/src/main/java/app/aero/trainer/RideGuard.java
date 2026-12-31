package app.aero.trainer;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import java.util.function.Consumer;

/**
 * The last line of defence for the rider. The web app releases the trainer
 * itself after 4 seconds without a workout heartbeat. If the web app stops
 * responding altogether, a trainer in ERG would hold its last target. This
 * class then releases it without the web app.
 */
final class RideGuard {

    /** One attempt to release the trainer. */
    interface Release {
        void cancel();
    }

    /** Leaves the web app time for its own 4-second watchdog and a 3-second command. */
    static final long SILENCE_MS = 8000;
    private static final int ATTEMPTS = 3;

    private final Context context;
    private final Consumer<Boolean> result;
    private final Handler main = new Handler(Looper.getMainLooper());
    private String trainer;
    private byte[] message;
    private Release release;

    /** The result says whether the trainer confirmed the release. */
    RideGuard(Context context, Consumer<Boolean> result) {
        this.context = context;
        this.result = result;
    }

    /**
     * The web app is alive and controls this trainer. Call at every heartbeat.
     * An ANT+ trainer comes with the message that releases it.
     */
    void hold(String address, byte[] message) {
        letGo();
        trainer = address;
        this.message = message;
        main.postDelayed(this::releaseNow, SILENCE_MS);
    }

    /** The trainer is released, or its rider has started a new command. */
    void letGo() {
        trainer = null;
        main.removeCallbacksAndMessages(null);
        if (release != null) release.cancel();
        release = null;
    }

    /** False if there is nothing to release. */
    boolean releaseNow() {
        if (trainer == null) return release != null;
        main.removeCallbacksAndMessages(null);
        attempt(trainer, ATTEMPTS);
        trainer = null;
        return true;
    }

    private void attempt(String address, int left) {
        Consumer<Boolean> done = (released) -> {
            release = null;
            if (released || left == 1) result.accept(released);
            else main.postDelayed(() -> attempt(address, left - 1), 1000);
        };
        release = message == null ? new TrainerRelease(context, address, done) : new AntRelease(message, done);
    }
}
