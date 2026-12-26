package app.aero.trainer;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Keeps Android from freezing the app while a ride is open and another app is
 * on screen. The ride itself still runs in the web app.
 */
public class RideService extends Service {

    /** What the service needs from the running app. */
    interface Ride {
        void act(String action);
        void closed();
    }

    static Ride ride;
    private static final String CHANNEL = "ride";
    private static final String ACT = "app.aero.trainer.act.";
    private static final int ID = 1;
    private static final String WARNINGS = "warnings";
    static final int WARNING = 2;
    static final String PAUSE_LABEL = "Pause";
    // Renewed by every update, so a hung web app can't keep the phone awake.
    private static final long AWAKE_MS = 20000;
    private PowerManager.WakeLock awake;

    static void show(Context context, String title, String text, boolean running) {
        try {
            context.startService(new Intent(context, RideService.class)
                .putExtra("title", title).putExtra("text", text).putExtra("running", running));
        } catch (IllegalStateException e) {
            // Android doesn't allow a new service now. The ride works while Aero is on screen.
        }
    }

    static void hide(Context context) {
        context.stopService(new Intent(context, RideService.class));
    }

    /** Stays after the ride until the rider has seen it. */
    static void warn(Context context) {
        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(
            new NotificationChannel(WARNINGS, "Trainer warnings", NotificationManager.IMPORTANCE_HIGH));
        notifications.notify(WARNING, new Notification.Builder(context, WARNINGS)
            .setSmallIcon(R.drawable.ic_ride)
            .setColor(context.getColor(R.color.aero_green))
            .setContentTitle("Check the trainer")
            .setContentText("Aero couldn't confirm that resistance is off.")
            .setContentIntent(open(context))
            .setAutoCancel(true)
            .build());
    }

    /** A button outside the app, for an action of the ride screen. */
    static PendingIntent press(Context context, String action) {
        return PendingIntent.getService(context, 1,
            new Intent(context, RideService.class).setAction(ACT + action), PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent open(Context context) {
        return PendingIntent.getActivity(context, 0,
            new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onCreate() {
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Current ride", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Shows the ride while other apps are open");
        channel.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "aero:ride");
        awake.setReferenceCounted(false);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int id) {
        String action = intent.getAction();
        if (action != null) {
            if (ride != null) ride.act(action.substring(ACT.length()));
            return START_NOT_STICKY;
        }
        boolean running = intent.getBooleanExtra("running", false);
        Notification notification = notification(intent.getStringExtra("title"), intent.getStringExtra("text"), running);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
                startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
            else startForeground(ID, notification);
        } catch (SecurityException | IllegalStateException e) {
            // Without the Bluetooth permission there is no trainer to keep.
            stopSelf();
            return START_NOT_STICKY;
        }
        if (running) awake.acquire(AWAKE_MS);
        else awake.release();
        return START_NOT_STICKY;
    }

    private Notification notification(String title, String text, boolean running) {
        Notification.Builder builder = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_ride)
            .setColor(getColor(R.color.aero_green))
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(open(this))
            .setCategory("workout")
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setOngoing(true);
        if (running)
            builder.addAction(new Notification.Action.Builder(null, PAUSE_LABEL, press(this, "pause")).build());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return builder.build();
    }

    /** The rider swiped the app away. */
    @Override
    public void onTaskRemoved(Intent root) {
        if (ride != null) ride.closed();
        else stopSelf();
    }

    @Override
    public void onDestroy() {
        awake.release();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
