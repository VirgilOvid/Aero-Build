import assert from "node:assert/strict";
import test from "node:test";
import { serviceTrustStore } from "../shell/desktop/certificates.js";

test("Packaged Linux service uses the host CA bundle across distributions", () => {
  for (const bundle of [
    "/etc/ssl/certs/ca-certificates.crt",
    "/etc/pki/tls/certs/ca-bundle.crt",
    "/etc/ssl/cert.pem",
  ]) {
    assert.deepEqual(
      serviceTrustStore("linux", {}, (p) => p === bundle),
      {
        SSL_CERT_FILE: bundle,
      },
    );
  }
  assert.deepEqual(
    serviceTrustStore("linux", {}, () => false),
    {},
  );
});

test("A Mac uses the bundle that comes with macOS", () => {
  const bundle = "/etc/ssl/cert.pem";
  assert.deepEqual(serviceTrustStore("darwin", {}, (p) => p === bundle), { SSL_CERT_FILE: bundle });
  if (process.platform === "darwin") assert.deepEqual(serviceTrustStore("darwin", {}), { SSL_CERT_FILE: bundle });
});

test("Explicit trust settings and native Windows certificate handling stay intact", () => {
  const unexpected = () => assert.fail("should not search for a bundle");
  for (const env of [
    { SSL_CERT_FILE: "/custom.pem" },
    { SSL_CERT_DIR: "/trusted" },
  ])
    assert.deepEqual(serviceTrustStore("linux", env, unexpected), {});
  assert.deepEqual(serviceTrustStore("win32", {}, unexpected), {});
});
