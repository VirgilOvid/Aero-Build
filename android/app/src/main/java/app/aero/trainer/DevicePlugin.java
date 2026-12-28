package app.aero.trainer;

import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.Rational;
import android.view.HapticFeedbackConstants;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.Arrays;
import java.util.Collections;

/** The parts of Android that the screens need and a web page can't reach. */
@CapacitorPlugin(
    name = "AeroDevice",
    permissions = @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" })
)
public class DevicePlugin extends Plugin implements RideService.Ride {

    private static final long TICK_MS = 250;

    private final Handler main = new Handler(Looper.getMainLooper());
    private RideGuard guard;
    private int textZoom;
    private volatile boolean riding;

    boolean isRiding() { return riding; }
    private boolean running;
    private boolean visible = true;
    private boolean closed;

    @Override
    public void load() {
        guard = new RideGuard(getContext().getApplicationContext(), this::released);
        RideService.ride = this;
    }

    /** The first screen is drawn, so the splash screen can go. */
    @PluginMethod
    public void ready(PluginCall call) {
        ((MainActivity) getActivity()).ready = true;
        call.resolve();
    }

    /**
     * Full screen while riding, with the screen kept on. Trainer control runs in
     * the WebView, and if the screen sleeps its timers slow down. The ride screen
     * fits its own large text to the display and can't scroll, so there the phone's
     * font size setting is left out.
     */
    @PluginMethod
    public void ride(PluginCall call) {
        boolean active = call.getBoolean("active", false);
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
            bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            WebSettings text = getBridge().getWebView().getSettings();
            if (textZoom == 0) textZoom = text.getTextZoom();
            riding = active;
            text.setTextZoom(active ? 100 : textZoom);
            if (active) {
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                bars.hide(WindowInsetsCompat.Type.systemBars());
            } else {
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                bars.show(WindowInsetsCompat.Type.systemBars());
                running = false;
                RideService.hide(getContext());
            }
            shape();
            // Asked once. Without it a ride still continues in the background, unseen.
            if (active && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                getPermissionState("notifications") == PermissionState.PROMPT)
                requestPermissionForAlias("notifications", call, "asked");
            else call.resolve();
        });
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        call.resolve();
    }

    /** What the notification shows. The first call starts the background service. */
    @PluginMethod
    public void status(PluginCall call) {
        main.post(() -> {
            // The page's last messages can come after closed().
            if (riding && !closed) {
                boolean before = running;
                running = call.getBoolean("running", false);
                RideService.show(getContext(), call.getString("title"), call.getString("text"), running);
                if (running != before) shape();
                tick();
            }
            call.resolve();
        });
    }

    /** The ride as a small window over other apps (.ride-mini in styles.css). */
    @PluginMethod
    public void mini(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (shrink()) call.resolve();
            else call.reject("Allow picture-in-picture for Aero in Android's settings");
        });
    }

    /** Android refuses this once it has removed the screen, which can be before the app hears of it. */
    private void shape() {
        try {
            getActivity().setPictureInPictureParams(window());
        } catch (IllegalStateException e) {
            // The app is closing.
        }
    }

    private boolean shrink() {
        try {
            return getActivity().enterPictureInPictureMode(window());
        } catch (IllegalStateException e) {
            return false;
        }
    }

    /** From Android 12 on, a running ride shrinks by itself when the rider leaves (window). */
    void leaving() {
        if (running && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) shrink();
    }

    void small(boolean on) {
        getBridge().triggerWindowJSEvent("aero:mini", "{ \"on\": " + on + " }");
    }

    private PictureInPictureParams window() {
        PictureInPictureParams.Builder window = new PictureInPictureParams.Builder()
            .setAspectRatio(new Rational(16, 9))
            .setActions(riding
                ? Arrays.asList(
                    button("down", "5% easier", R.drawable.ic_minus),
                    running ? button("pause", RideService.PAUSE_LABEL, R.drawable.ic_pause) : button("resume", "Ride", R.drawable.ic_play),
                    button("up", "5% harder", R.drawable.ic_plus))
                : Collections.emptyList());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
            window.setAutoEnterEnabled(running).setSeamlessResizeEnabled(false);
        return window.build();
    }

    private RemoteAction button(String action, String label, int icon) {
        return new RemoteAction(Icon.createWithResource(getContext(), icon), label, label,
            RideService.press(getContext(), action));
    }

    @PluginMethod
    public void hold(PluginCall call) {
        String message = call.getString("message");
        byte[] bytes = message == null ? null : Base64.decode(message, Base64.NO_WRAP);
        main.post(() -> guard.hold(call.getString("address"), bytes));
        call.resolve();
    }

    @PluginMethod
    public void letGo(PluginCall call) {
        main.post(guard::letGo);
        call.resolve();
    }

    /**
     * Android slows the timers of a page that isn't on screen, at worst to once a
     * minute. These events stand in for them (clock.mjs).
     */
    private final Runnable ticking = new Runnable() {
        @Override
        public void run() {
            if (!running || visible) return;
            getBridge().triggerWindowJSEvent("aero:tick");
            main.postDelayed(this, TICK_MS);
        }
    };

    private void tick() {
        main.removeCallbacks(ticking);
        main.post(ticking);
    }

    @Override
    protected void handleOnStart() {
        visible = true;
    }

    @Override
    protected void handleOnStop() {
        visible = false;
        tick();
    }

    @Override
    public void act(String action) {
        getBridge().triggerWindowJSEvent("aero:act", "{ \"action\": \"" + action + "\" }");
    }

    /** The web app is gone, so nothing else will release the trainer. */
    @Override
    public void closed() {
        closed = true;
        running = false;
        if (!guard.releaseNow()) RideService.hide(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        closed();
        if (RideService.ride == this) RideService.ride = null;
    }

    private void released(boolean confirmed) {
        if (closed || !riding) RideService.hide(getContext());
        else if (confirmed) RideService.show(getContext(), "Ride paused", "The trainer is released.", false);
        if (!confirmed) RideService.warn(getContext());
    }

    /** Follows the phone's touch feedback setting and needs no permission. */
    @PluginMethod
    public void haptic(PluginCall call) {
        boolean confirm = "confirm".equals(call.getString("kind"));
        int effect = !confirm
            ? HapticFeedbackConstants.VIRTUAL_KEY
            : Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                ? HapticFeedbackConstants.CONFIRM
                : HapticFeedbackConstants.LONG_PRESS;
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().getDecorView().performHapticFeedback(effect);
            call.resolve();
        });
    }
}
