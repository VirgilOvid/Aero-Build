package app.aero.trainer;

import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.hardware.usb.UsbRequest;
import android.os.SystemClock;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.concurrent.TimeoutException;
import java.util.function.Consumer;

/** An open USB ANT+ stick. Its own thread reads until the stick is closed, pulled out or fails. */
final class AntStick implements AntRelease.Port {

    private final UsbDeviceConnection connection;
    private final UsbInterface port;
    private final UsbEndpoint in;
    private final UsbEndpoint out;
    private final Thread reader;
    private volatile boolean open = true;
    private volatile Consumer<byte[]> listener;

    AntStick(UsbManager usb, UsbDevice device, Consumer<byte[]> received, Runnable lost) throws IOException {
        port = device.getInterface(0);
        in = endpoint(UsbConstants.USB_DIR_IN);
        out = endpoint(UsbConstants.USB_DIR_OUT);
        connection = usb.openDevice(device);
        if (connection == null) throw new IOException("Could not open the ANT+ stick. Unplug it and plug it in again.");
        // The desktop does this too. It clears a transfer that a killed app left half done.
        connection.setConfiguration(device.getConfiguration(0));
        if (!connection.claimInterface(port, true)) {
            connection.close();
            throw new IOException("Another app is using the ANT+ stick. Close it and try again.");
        }
        reader = new Thread(() -> read(received, lost), "ANT+ stick");
        reader.start();
    }

    private UsbEndpoint endpoint(int direction) throws IOException {
        for (int i = 0; i < port.getEndpointCount(); i++)
            if (port.getEndpoint(i).getDirection() == direction) return port.getEndpoint(i);
        throw new IOException("This ANT+ stick is not supported");
    }

    private void read(Consumer<byte[]> received, Runnable lost) {
        // One packet at a time. A longer read would hold a full packet back until the next one arrives.
        ByteBuffer buffer = ByteBuffer.allocateDirect(in.getMaxPacketSize());
        UsbRequest request = new UsbRequest();
        boolean working = request.initialize(connection, in);
        boolean queued = false;
        int empty = 0;
        // Android reports a failed read as an empty one. A few can happen, a row of them means it's broken.
        while (open && working && empty < 20) {
            if (!queued) {
                buffer.clear();
                if (!request.queue(buffer)) break;
                queued = true;
            }
            try {
                // The time limit only lets close() end this loop. The read stays queued, so no bytes are lost.
                working = connection.requestWait(200) != null;
            } catch (TimeoutException e) {
                continue;
            }
            queued = false;
            if (buffer.position() == 0) {
                empty++;
                SystemClock.sleep(10);
                continue;
            }
            empty = 0;
            byte[] data = new byte[buffer.position()];
            buffer.flip();
            buffer.get(data);
            received.accept(data);
            Consumer<byte[]> also = listener;
            if (also != null) also.accept(data);
        }
        request.close();
        synchronized (this) {
            connection.releaseInterface(port);
            connection.close();
        }
        if (open) lost.run();
    }

    /** False if the stick is gone or doesn't take the data within a second. */
    @Override
    public synchronized boolean write(byte[] data) {
        return connection.bulkTransfer(out, data, data.length, 1000) == data.length;
    }

    @Override
    public void listen(Consumer<byte[]> listener) {
        this.listener = listener;
    }

    /** Returns when the stick is free to open again. */
    void close() {
        open = false;
        try {
            reader.join();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
