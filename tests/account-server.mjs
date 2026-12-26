// The account server for AccountTest.java on the emulator, which reaches this machine at
// 10.0.2.2. It has a certificate of its own and a database that nobody needs afterwards.
// Never use this outside a test.
//   DATABASE_URL=postgres://… node account-server.mjs <port>
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app.ts";
import { connect, migrate } from "../server/database.ts";
import { createSeal } from "../server/logins.ts";

const [cert, key] = ["cert.pem", "key.pem"].map((name) => join(mkdtempSync(join(tmpdir(), "aero-")), name));
execFileSync("openssl", [
  "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
  "-subj", "/CN=Aero test", "-addext", "subjectAltName=IP:10.0.2.2", "-keyout", key, "-out", cert,
], { stdio: "ignore" });
const db = connect(process.env.DATABASE_URL);
await migrate(db);
let mail = "";
const app = createApp(db, {
  send: async ({ text }) => void (mail = text),
  seal: createSeal("only for the tests on this machine"),
});
const port = Number(process.argv[2]);
createServer({ cert: readFileSync(cert), key: readFileSync(key) }, (req, res) => {
  // The test reads its mail here.
  if (req.url === "/mail") return res.end(mail);
  res.on("finish", () => console.log(req.method, req.url, res.statusCode));
  app.emit("request", req, res);
})
  .on("tlsClientError", (error) => console.log("Refused:", error.code))
  .listen(port, () => console.log("Listening on", port));
