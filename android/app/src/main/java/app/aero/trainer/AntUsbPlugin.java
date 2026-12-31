package app.aero.trainer;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbManager;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.TreeMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Moves bytes to and from a USB ANT+ stick. mobile/ant-stick.ts speaks its protocol. */
@CapacitorPlugin(name = "AntUsb")
public class AntUsbPlugin extends Plugin {

    private static final String PERMISSION = "app.aero.trainer.USB_PERMISSION";

    // Opening, writing and closing take turns here, away from the thread that every plugin shares.
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private AntStick stick;
    private UsbManager usb;
    private PluginCall asking;

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (!UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(intent.getAction())) answered();
            changed();
        }
    };

    @Override
    public void load() {
        usb = (UsbManager) getContext().getSystemService(Context.USB_SERVICE);
        IntentFilter filter = new IntentFilter(PERMISSION);
        filter.addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED);
        filter.addAction(UsbManager.ACTION_USB_DEVICE_DETACHED);
        ContextCompat.registerReceiver(getContext(), receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    protected void handleOnDestroy() {
        getContext().unregisterReceiver(receiver);
        io.execute(this::closeStick);
        io.shutdown();
    }

    /**
     * Android offers to open Aero when a stick is plugged in, and allows it to use the
     * stick then. The app keeps running, so a ride goes on and only hears about the stick.
     */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(intent.getAction())) changed();
    }

    private void changed() {
        notifyListeners("change", new JSObject());
    }

    /** The ANTUSB2 and ANTUSB-m sticks, as in res/xml/ant_sticks.xml. */
    private UsbDevice attached() {
        if (usb == null) return null;
        for (UsbDevice device : new TreeMap<>(usb.getDeviceList()).values()) {
            int product = device.getProductId();
            if (device.getVendorId() == 0x0FCF && (product == 0x1008 || product == 0x1009)) return device;
        }
        return null;
    }

    @PluginMethod
    public void find(PluginCall call) {
        UsbDevice device = attached();
        JSObject result = new JSObject();
        if (device != null) {
            result.put("stick", device.getDeviceName());
            result.put("allowed", usb.hasPermission(device));
        }
        call.resolve(result);
    }

    @PluginMethod
    public void open(PluginCall call) {
        UsbDevice device = attached();
        if (device != null && !usb.hasPermission(device) && Boolean.TRUE.equals(call.getBoolean("ask", false))) {
            synchronized (this) {
                asking = call;
            }
            Intent answer = new Intent(PERMISSION).setPackage(getContext().getPackageName());
            usb.requestPermission(
                device,
                PendingIntent.getBroadcast(getContext(), 0, answer, PendingIntent.FLAG_IMMUTABLE)
            );
        } else openStick(call);
    }

    /** The rider answered Android's question, or pulled the stick out instead. */
    private synchronized void answered() {
        if (asking != null) openStick(asking);
        asking = null;
    }

    private void openStick(PluginCall call) {
        io.execute(() -> {
            closeStick();
            try {
                UsbDevice device = attached();
                if (device == null) call.reject("The ANT+ stick was unplugged");
                else if (!usb.hasPermission(device))
                    call.reject("Aero needs permission to use the ANT+ stick. Scan ANT+ again and choose OK.");
                else {
                    stick = new AntStick(usb, device, this::received, () -> notifyListeners("lost", new JSObject()));
                    AntRelease.port = stick;
                    call.resolve();
                }
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        });
    }

    private void received(byte[] data) {
        JSObject event = new JSObject();
        event.put("data", Base64.encodeToString(data, Base64.NO_WRAP));
        notifyListeners("data", event);
    }

    private void closeStick() {
        if (stick != null) stick.close();
        if (AntRelease.port == stick) AntRelease.port = null;
        stick = null;
    }

    @PluginMethod
    public void write(PluginCall call) {
        byte[] data = Base64.decode(call.getString("data", ""), Base64.NO_WRAP);
        io.execute(() -> {
            if (stick != null && stick.write(data)) call.resolve();
            else call.reject("The ANT+ stick stopped answering. Unplug it and plug it in again.");
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        io.execute(() -> {
            closeStick();
            call.resolve();
        });
    }
}
