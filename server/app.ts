// The API that Aero on Android and on the desktop talks to. Their native side makes
// the requests, so web pages have no access: there are no CORS headers and no cookies.
import { createServer, type IncomingMessage } from "node:http";
import { changePassword, close, known, overview, recover, sendCode, signIn, signOut, signUp } from "./accounts.ts";
import type { Database } from "./database.ts";
import { createLimiter } from "./limiter.ts";
import { keepFault, readFault } from "./faults.ts";
import { SERVICE, shareLogin, type Seal } from "./logins.ts";
import { type Mail, mails, type Send } from "./mail.ts";
import { icuPage } from "./pages.ts";
import { Refused } from "./refused.ts";
import { loadRecording, RIDE, saveRecording, sync } from "./sync.ts";

export type Options = {
  /** Without it, nobody can create an account or replace a forgotten password. */
  send?: Send | undefined;
  /** Without it, logins to other services stay on each device. */
  seal?: Seal | undefined;
  /** For a browser, by path: the privacy policy and the terms (pages.ts). */
  pages?: Map<string, string>;
  /** Bytes for each account. */
  quota?: number;
  log?: (message: string, error: unknown) => void;
  now?: () => number;
};

/** Without the details of a database error, which can have the rider's data in them. */
export const logError = (message: string, error: unknown) =>
  console.error(message, error instanceof Error ? error.stack : error);

const MAX_JSON = 8_000_000;
const MAX_RECORDING = 16_000_000; // As in sync.py. A 12-hour ride has about 2 MB.

async function read(req: IncomingMessage, most: number) {
  const tooLarge = new Refused(413, "Too large");
  if (Number(req.headers["content-length"] ?? 0) > most) throw tooLarge;
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > most) throw tooLarge;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function json(req: IncomingMessage, most = 4096) {
  try {
    return JSON.parse((await read(req, most)).toString("utf8"));
  } catch (e) {
    throw e instanceof SyntaxError ? new Refused(400, "Unreadable request") : e;
  }
}

export function createApp(
  db: Database,
  { send, seal, pages, quota = 100_000_000, log = logError, now = Date.now }: Options = {},
) {
  const count = createLimiter(now);

  async function email(mail: Mail) {
    if (!send) throw new Refused(503, "Aero can’t send email yet. Try again later.");
    try {
      await send(mail);
    } catch (e) {
      log("Email", e);
      throw new Refused(503, "The email couldn’t be sent. Try again later.");
    }
  }
  /** Good to know for the rider, but the password is changed already. */
  const tellChanged = (to: string) => void email({ to, ...mails.changed() }).catch(() => {});

  async function answer(req: IncomingMessage): Promise<unknown> {
    const { pathname } = new URL(req.url ?? "/", "http://aero");
    const route = `${req.method} ${pathname}`;
    if (route === "GET /health") {
      await db.query("SELECT 1");
      return {};
    }
    // Railway sets this header itself. A client can't choose it.
    const from = String(req.headers["x-real-ip"] ?? req.socket.remoteAddress);
    if (/^POST \/v1\/(codes|accounts|devices|password)$/.test(route)) {
      count("from " + from, 30);
      const body = await json(req);
      const address = String(body?.email).trim().toLowerCase();
      if (route === "POST /v1/codes") {
        return sendCode(db, body, email, now, () => {
          // Nobody's mailbox gets flooded, and the email service has a limit too.
          count("mail to " + address, 3);
          count("mail from " + from, 10);
          count("mail", 60);
        });
      }
      count("email " + address, 100);
      if (route === "POST /v1/accounts") return signUp(db, body, now);
      if (route === "POST /v1/devices") return signIn(db, body);
      const answer = await recover(db, body, now);
      tellChanged(address);
      return answer;
    }

    // Without an account, and without a word about who sent it (faults.ts).
    if (route === "POST /v1/faults") {
      count("faults from " + from, 20);
      count("faults", 300);
      return keepFault(db, readFault(await json(req)), now());
    }

    const key = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? "")?.[1];
    if (!key) throw new Refused(401, "Sign in again");
    const who = await known(db, key);
    if (route === "POST /v1/sync")
      return sync(db, who.account, await json(req, MAX_JSON), { quota, now });
    if (route === "GET /v1/account") return overview(db, who, quota);
    if (route === "PUT /v1/account/password") {
      count("password of " + who.account, 10);
      return tellChanged(await changePassword(db, who, await json(req)));
    }
    if (route === "POST /v1/account/delete") {
      count("password of " + who.account, 10);
      return close(db, who, await json(req));
    }
    const [, folder, id = ""] = /^\/v1\/(recordings|devices|logins)\/([\w-]+)$/.exec(pathname) ?? [];
    if (folder === "logins" && req.method === "POST" && SERVICE.test(id) && seal)
      return shareLogin(db, seal, who.account, id, await json(req), now());
    if (folder === "devices" && req.method === "DELETE")
      return signOut(db, who, id === "this" ? who.device : id);
    if (folder === "recordings" && RIDE.test(id)) {
      if (req.method === "GET") return loadRecording(db, who.account, id);
      if (req.method === "PUT")
        return saveRecording(db, who.account, id, await read(req, MAX_RECORDING), quota);
    }
    throw new Refused(404, "Update Aero, then try again");
  }

  const server = createServer(async (req, res) => {
    const [path, query = ""] = req.url!.split("?");
    const back = path === "/intervals";
    const page = /^(GET|HEAD)$/.test(req.method!) && (back ? icuPage(query) : pages?.get(path!));
    if (page) {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": Buffer.byteLength(page),
        "Cache-Control": back ? "no-store" : "max-age=3600",
        // Only its own text and look.
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      });
      return void res.end(page);
    }
    let status = 200;
    let reply: unknown;
    try {
      reply = await answer(req);
    } catch (e) {
      if (e instanceof Refused) {
        status = e.status;
        reply = { error: e.message };
      } else {
        if (!req.destroyed) log(`${req.method} ${req.url?.split("/").slice(0, 3).join("/")}`, e);
        status = 500;
        reply = { error: "Something went wrong. Try again later." };
      }
    }
    if (res.destroyed) return;
    const binary = Buffer.isBuffer(reply);
    const body = binary ? (reply as Buffer) : Buffer.from(JSON.stringify(isPlain(reply) ? reply : {}));
    res.writeHead(status, {
      "Content-Type": binary ? "application/gzip" : "application/json",
      "Content-Length": body.length,
      "Cache-Control": "no-store",
      // The rest of a request that was too large isn't read.
      ...(req.complete ? {} : { Connection: "close" }),
    });
    res.end(body);
  });
  server.requestTimeout = 120_000;
  return server;
}
const isPlain = (v: unknown) => Object.getPrototypeOf(v ?? 0) === Object.prototype;
