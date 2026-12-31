package app.aero.trainer;

import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.URL;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Requests to the rider's own computer (sync.py). It has a certificate that it
 * made itself, so no authority can vouch for it. The rider's code does, once.
 * After that, only the same certificate will do.
 */
@CapacitorPlugin(name = "Lan")
public class LanPlugin extends Plugin {

    private static final int CONNECT_MS = 6000;
    private static final int ANSWER_MS = 30000;
    private static final int MAX_BYTES = 16_000_000;

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    /** Kept, because Android opens a new connection for another socket factory. */
    private Pin pin;

    private interface Work {
        JSObject run() throws IOException, GeneralSecurityException;
    }

    /** Only looks at the certificate. Nothing is sent. */
    @PluginMethod
    public void certificate(PluginCall call) {
        String host = call.getString("host", "");
        int port = call.getInt("port", 0);
        run(call, () -> {
            Pin any = new Pin(null);
            try (Socket plain = new Socket(Proxy.NO_PROXY)) {
                plain.connect(new InetSocketAddress(host, port), CONNECT_MS);
                plain.setSoTimeout(ANSWER_MS);
                try (SSLSocket secure = (SSLSocket) any.sockets.createSocket(plain, host, port, true)) {
                    secure.startHandshake();
                }
            }
            return new JSObject().put("fingerprint", any.seen).put("model", Build.MODEL);
        });
    }

    @PluginMethod
    public void request(PluginCall call) {
        String fingerprint = call.getString("fingerprint", "");
        run(call, () -> {
            if (fingerprint.isEmpty()) throw new CertificateException("No certificate to expect");
            if (pin == null || !fingerprint.equals(pin.expected)) pin = new Pin(fingerprint);
            URL url = new URL("https", call.getString("host", ""), call.getInt("port", 0), "/" + call.getString("path", ""));
            HttpsURLConnection connection = (HttpsURLConnection) url.openConnection(Proxy.NO_PROXY);
            connection.setSSLSocketFactory(pin.sockets);
            // The certificate itself is checked, so its name doesn't matter.
            connection.setHostnameVerifier((name, session) -> true);
            connection.setConnectTimeout(CONNECT_MS);
            connection.setReadTimeout(ANSWER_MS);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/octet-stream");
            connection.setRequestProperty("Authorization", "Bearer " + call.getString("key", ""));
            byte[] body = Base64.decode(call.getString("body", ""), Base64.DEFAULT);
            connection.setDoOutput(true);
            connection.setFixedLengthStreamingMode(body.length);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body);
            }
            int status = connection.getResponseCode();
            try (InputStream in = status < 400 ? connection.getInputStream() : connection.getErrorStream()) {
                String answer = in == null ? "" : Base64.encodeToString(read(in), Base64.NO_WRAP);
                return new JSObject().put("status", status).put("body", answer);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
    }

    private void run(PluginCall call, Work work) {
        worker.execute(() -> {
            try {
                call.resolve(work.run());
            } catch (IOException | GeneralSecurityException | IllegalArgumentException e) {
                for (Throwable t = e; t != null; t = t.getCause())
                    if (t instanceof CertificateException) {
                        call.reject("Another certificate", "certificate");
                        return;
                    }
                call.reject(e instanceof SSLException ? "No secure connection" : "No connection", "unreachable");
            }
        });
    }

    private static byte[] read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] part = new byte[65536];
        for (int n = in.read(part); n >= 0; n = in.read(part)) {
            if (out.size() + n > MAX_BYTES) throw new IOException("Too large");
            out.write(part, 0, n);
        }
        return out.toByteArray();
    }

    /** Accepts one certificate. Without one to expect, it only notes which it saw. */
    private static final class Pin implements X509TrustManager {

        final String expected;
        final SSLSocketFactory sockets;
        volatile String seen;

        Pin(String expected) throws GeneralSecurityException {
            this.expected = expected;
            SSLContext context = SSLContext.getInstance("TLS");
            context.init(null, new TrustManager[] { this }, null);
            sockets = context.getSocketFactory();
        }

        @Override
        public void checkServerTrusted(X509Certificate[] chain, String type) throws CertificateException {
            StringBuilder print = new StringBuilder();
            try {
                for (byte b : MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded())) print.append(String.format("%02x", b));
            } catch (GeneralSecurityException e) {
                throw new CertificateException(e);
            }
            if (expected != null && !expected.contentEquals(print)) throw new CertificateException("Another certificate");
            seen = print.toString();
        }

        @Override
        public void checkClientTrusted(X509Certificate[] chain, String type) throws CertificateException {
            throw new CertificateException("Not a server");
        }

        @Override
        public X509Certificate[] getAcceptedIssuers() {
            return new X509Certificate[0];
        }
    }
}
