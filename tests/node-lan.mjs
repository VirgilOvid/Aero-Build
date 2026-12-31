// What LanPlugin.java does, with Node's own TLS.
import https from "node:https";
import tls from "node:tls";
import { createHash } from "node:crypto";

const own = { rejectUnauthorized: false };
const print = (raw) => createHash("sha256").update(raw).digest("hex");
const fail = (code) => (e) => {
  throw Object.assign(Error(e.message), { code });
};

export const lan = {
  certificate: ({ host, port }) =>
    new Promise((resolve, reject) => {
      const socket = tls.connect({ host, port, ...own }, () => {
        resolve({ fingerprint: print(socket.getPeerCertificate().raw), model: "Test phone" });
        socket.end();
      });
      socket.on("error", reject);
    }).catch(fail("unreachable")),
  async request({ host, port, path, fingerprint, key, body }) {
    const seen = await lan.certificate({ host, port });
    if (seen.fingerprint !== fingerprint) fail("certificate")(Error("Another certificate"));
    return new Promise((resolve, reject) => {
      const headers = { Authorization: "Bearer " + key };
      const request = https.request({ host, port, ...own, path: "/" + path, method: "POST", headers }, (res) => {
        const parts = [];
        res.on("data", (part) => parts.push(part));
        res.on("end", () =>
          resolve({ status: res.statusCode, body: Buffer.concat(parts).toString("base64") }),
        );
      });
      request.on("error", reject);
      request.end(Buffer.from(body, "base64"));
    });
  },
};
