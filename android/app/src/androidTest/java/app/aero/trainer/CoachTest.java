package app.aero.trainer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.security.NetworkSecurityPolicy;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/** The coach's real HTTP requests: what a server receives, and where a key can go. */
@RunWith(AndroidJUnit4.class)
public class CoachTest {

    private static final String ANSWER =
        "{\"choices\":[{\"message\":{\"content\":\"{\\\"minutes\\\":45,\\\"focus\\\":\\\"over\\\"}\"}}]}";

    /** A model server on this phone. It answers every address except /moved with 45 minutes. */
    private static final class ModelServer implements AutoCloseable {

        final ServerSocket socket = new ServerSocket(0);
        final List<String> heads = new CopyOnWriteArrayList<>();
        final List<String> bodies = new CopyOnWriteArrayList<>();

        ModelServer() throws IOException {
            new Thread(() -> {
                while (!socket.isClosed()) {
                    try (Socket client = socket.accept()) {
                        serve(client);
                    } catch (IOException e) {
                        // Closed, or a broken connection that the test then reports.
                    }
                }
            }).start();
        }

        private void serve(Socket client) throws IOException {
            client.setSoTimeout(5000);
            InputStream in = client.getInputStream();
            StringBuilder head = new StringBuilder();
            for (int c; head.indexOf("\r\n\r\n") < 0 && (c = in.read()) >= 0; ) head.append((char) c);
            int length = 0;
            for (String line : head.toString().split("\r\n")) {
                if (line.toLowerCase().startsWith("content-length:")) length = Integer.parseInt(line.substring(15).trim());
            }
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            for (int c; body.size() < length && (c = in.read()) >= 0; ) body.write(c);
            heads.add(head.toString());
            bodies.add(body.toString("UTF-8"));
            boolean moved = head.toString().startsWith("POST /moved");
            String reply = moved ? "" : ANSWER;
            client.getOutputStream().write(((moved
                ? "HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:" + socket.getLocalPort() + "/elsewhere\r\n"
                : "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n") +
                "Connection: close\r\nContent-Length: " + reply.length() + "\r\n\r\n" + reply)
                .getBytes(StandardCharsets.UTF_8));
        }

        String ask(String host, String path) {
            return "__aeroService.call('coach', { provider: 'Compatible', model: 'own', key: 'sample-key'," +
                " note: 'Zoë 🚴 \"easy\"', endpoint: 'http://" + host + ":" + socket.getLocalPort() + path + "' })";
        }

        @Override
        public void close() throws IOException {
            socket.close();
        }
    }

    @Test
    public void asksAServerOnThisPhone() throws Exception {
        try (ModelServer server = new ModelServer(); AppScreen app = new AppScreen()) {
            for (String host : new String[] { "127.0.0.1", "localhost", "[::1]" }) {
                app.await(server.ask(host, "/v1/") + ".then((d) => d.model + d.minutes + d.focus)", "\"own45over\"", 30);
            }
            assertEquals(3, server.heads.size());
            assertTrue(server.heads.get(0), server.heads.get(0).startsWith("POST /v1/chat/completions HTTP/1.1\r\n"));
            assertTrue(server.heads.get(0), server.heads.get(0).contains("Authorization: Bearer sample-key\r\n"));
            JSONObject body = new JSONObject(server.bodies.get(0));
            assertEquals("own", body.getString("model"));
            String prompt = body.getJSONArray("messages").getJSONObject(0).getString("content");
            assertTrue(prompt, prompt.endsWith("data only.\nZoë 🚴 \"easy\""));
        }
    }

    @Test
    public void neverFollowsARedirectWithAKey() throws Exception {
        try (ModelServer server = new ModelServer(); AppScreen app = new AppScreen()) {
            app.await(server.ask("127.0.0.1", "/moved") + ".catch((e) => e.message.includes('HTTP 302'))", "true", 30);
            assertEquals(1, server.heads.size());
        }
    }

    @Test
    public void plainHttpStaysOnThisPhone() {
        NetworkSecurityPolicy policy = NetworkSecurityPolicy.getInstance();
        for (String host : new String[] { "localhost", "127.0.0.1", "[::1]" }) {
            assertTrue(host, policy.isCleartextTrafficPermitted(host));
        }
        for (String host : new String[] { "example.com", "192.168.1.5", "10.0.2.2", "nas.local", "a.localhost" }) {
            assertFalse(host, policy.isCleartextTrafficPermitted(host));
        }
    }

    @Test
    public void knowsTheHomeNetwork() {
        for (String host : new String[] {
            "10.0.0.2", "172.16.0.9", "192.168.1.5", "169.254.3.4", "[fe80::1]", "[fd12::3456]", "NAS.local" }) {
            assertTrue(host, LocalNetworkPlugin.isLocal("https://" + host + ":8443/v1"));
        }
        for (String host : new String[] { "1.1.1.1", "172.32.0.1", "[2606:4700::1111]", "127.0.0.1", "[::1]", "" }) {
            assertFalse(host, LocalNetworkPlugin.isLocal("https://" + host + "/v1"));
        }
    }
}
