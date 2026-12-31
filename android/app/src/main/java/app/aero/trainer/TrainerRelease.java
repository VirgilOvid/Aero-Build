package app.aero.trainer;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import java.util.UUID;
import java.util.function.Consumer;

/**
 * Sends one FTMS Stop to the trainer. Android shares the radio link between
 * this connection and the web app's, so it also works while the web app hangs
 * and still holds its own.
 */
@SuppressLint("MissingPermission")
final class TrainerRelease extends BluetoothGattCallback implements RideGuard.Release {

    private static final UUID SERVICE = UUID.fromString("00001826-0000-1000-8000-00805f9b34fb");
    private static final UUID CONTROL = UUID.fromString("00002ad9-0000-1000-8000-00805f9b34fb");
    private static final UUID INDICATIONS = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final byte[] REQUEST_CONTROL = { 0 };
    private static final byte[] STOP = { 8, 1 };
    private static final long LIMIT_MS = 15000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Consumer<Boolean> result;
    private BluetoothGatt gatt;
    private boolean finished;

    /** The result arrives on the main thread: whether the trainer confirmed the stop. */
    TrainerRelease(Context context, String address, Consumer<Boolean> result) {
        this.result = result;
        main.postDelayed(() -> finish(false), LIMIT_MS);
        try {
            BluetoothAdapter adapter = context.getSystemService(BluetoothManager.class).getAdapter();
            gatt = adapter.getRemoteDevice(address).connectGatt(context, false, this, BluetoothDevice.TRANSPORT_LE);
        } catch (RuntimeException e) {
            // No Bluetooth, no permission, or not a Bluetooth address.
        }
        if (gatt == null) main.post(() -> finish(false));
    }

    @Override
    public void cancel() {
        main.post(() -> {
            finished = true;
            close();
        });
    }

    private void finish(boolean released) {
        if (finished) return;
        finished = true;
        close();
        result.accept(released);
    }

    private void close() {
        main.removeCallbacksAndMessages(null);
        if (gatt == null) return;
        try {
            gatt.disconnect();
            gatt.close();
        } catch (RuntimeException e) {
            // Permission withdrawn meanwhile.
        }
        gatt = null;
    }

    /** Runs a step on the main thread. A step that can't start ends the attempt. */
    private void step(java.util.function.BooleanSupplier work) {
        main.post(() -> {
            if (finished || gatt == null) return;
            boolean started = false;
            try {
                started = work.getAsBoolean();
            } catch (RuntimeException e) {
                // Permission withdrawn meanwhile.
            }
            if (!started) finish(false);
        });
    }

    private BluetoothGattCharacteristic control() {
        BluetoothGattService service = gatt.getService(SERVICE);
        return service == null ? null : service.getCharacteristic(CONTROL);
    }

    @SuppressWarnings("deprecation") // The replacements need Android 13.
    private boolean write(byte[] frame) {
        BluetoothGattCharacteristic control = control();
        int confirmed = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
            return gatt.writeCharacteristic(control, frame, confirmed) == 0;
        control.setWriteType(confirmed);
        return control.setValue(frame) && gatt.writeCharacteristic(control);
    }

    @SuppressWarnings("deprecation")
    private boolean listen() {
        BluetoothGattCharacteristic control = control();
        BluetoothGattDescriptor indications = control == null ? null : control.getDescriptor(INDICATIONS);
        if (indications == null || !gatt.setCharacteristicNotification(control, true)) return false;
        byte[] on = BluetoothGattDescriptor.ENABLE_INDICATION_VALUE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
            return gatt.writeDescriptor(indications, on) == 0;
        return indications.setValue(on) && gatt.writeDescriptor(indications);
    }

    @Override
    public void onConnectionStateChange(BluetoothGatt gatt, int status, int state) {
        if (state == BluetoothProfile.STATE_CONNECTED) step(() -> this.gatt.discoverServices());
        else step(() -> false);
    }

    @Override
    public void onServicesDiscovered(BluetoothGatt gatt, int status) {
        step(this::listen);
    }

    @Override
    public void onDescriptorWrite(BluetoothGatt gatt, BluetoothGattDescriptor descriptor, int status) {
        step(() -> write(REQUEST_CONTROL));
    }

    @Override
    public void onCharacteristicWrite(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, int status) {
        if (status != BluetoothGatt.GATT_SUCCESS) step(() -> false);
    }

    @Override
    @SuppressWarnings("deprecation") // Android 12 and older call this one.
    public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic) {
        onCharacteristicChanged(gatt, characteristic, characteristic.getValue());
    }

    /** The answer to a command: 128, the command, then 1 for success. */
    @Override
    public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic characteristic, byte[] answer) {
        if (!CONTROL.equals(characteristic.getUuid()) || answer.length < 3 || answer[0] != (byte) 128) return;
        // Stop even if the trainer says that it won't hand over control.
        if (answer[1] == REQUEST_CONTROL[0]) step(() -> write(STOP));
        else if (answer[1] == STOP[0]) main.post(() -> finish(answer[2] == 1));
    }
}
