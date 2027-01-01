// The phone's side of the rider's account: requests to the server (server/app.ts),
// and the data that syncs. account.mjs decides when. The device's key never leaves
// this file but for the server it belongs to. As account.py on the desktop.
import { readRide } from "../shared/checks.ts";
import type { Row } from "./catalog.ts";
import { Refusal } from "./errors.ts";
import { pack, unpack } from "./gzip.ts";
import type { Http, HttpRequest } from "./intervals.ts";
import { keepRides, removeRides } from "./records.ts";
import type { Change, Store } from "./store.ts";
import type { Vault } from "./sync.ts";

const NAME = "account";
type Saved = { server: string; key: string; email: string; account: string };
type Body = Record<string, any>;

/** The phone's model, from "… Android 16; Pixel 9 Build/…". Newer ones may say "K". */
export function phoneName(agent: string) {
  const model = /Android [^;)]*; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(agent)?.[1]?.trim();
  return model && model.length > 1 ? model.slice(0, 60) : "Phone";
}

export function createAccountService({
  http,
  vault,
  store,
  name,
  now = Date.now,
}: {
  http: Http;
  vault: Vault;
  store: Store;
  name: string;
  now?: () => number;
}) {
  async function saved(): Promise<Saved | null> {
    // A key that can't be read is as good as none: the rider signs in again.
    const { value } = await vault.get({ name: NAME }).catch(() => ({ value: null }));
    return value ? JSON.parse(value) : null;
  }

  async function ask(
    { server, key }: { server: string; key?: string },
    method: string,
    path: string,
    options: Partial<HttpRequest> = {},
  ) {
    const { headers, ...rest } = options;
    const { status, data } = await http({
      url: server + path,
      method,
      connectTimeout: 20000,
      readTimeout: 60000,
      // Never follow a redirect with the key or a password.
      disableRedirects: true,
      headers: {
        ...(key && { Authorization: "Bearer " + key }),
        ...(rest.data === undefined ? {} : { "Content-Type": "application/json" }),
        ...headers,
      },
      ...rest,
    }).catch(() => {
      // Native errors can quote the request, so never pass them on.
      throw new Refusal("Can’t reach the account. Check the internet connection.");
    });
    if (status === 200) return data;
    const text = typeof data?.error === "string" && data.error.slice(0, 200);
    throw Object.assign(new Refusal(text || "The account isn’t available. Try again later."), {
      status,
    });
  }

  /** With the key of this phone. The account may not know it any more. */
  async function request(method: string, path: string, options?: Partial<HttpRequest>) {
    const account = await saved();
    if (!account) throw new Refusal("Sign in first");
    try {
      return await ask(account, method, path, options);
    } catch (e) {
      if ((e as { status?: number }).status === 401) await vault.clear({ name: NAME });
      throw e;
    }
  }

  /** The address goes to no other server than an encrypted one. */
  function check(server: string) {
    if (!/^https:\/\/[\w.-]+(:\d+)?$/.test(server)) throw new Refusal("Unknown server");
  }

  async function signIn({ server, email, password, code, keep, agreed }: Body, path: string) {
    check(server);
    const device = { name, platform: "android" };
    const { key, account } = await ask({ server }, "POST", path, {
      data: { email, password, code, device, agreed },
    });
    // What another account had is of no use for this one.
    if (account !== keep) await store.write([{ table: "library", key: NAME }]);
    await vault.set({ name: NAME, value: JSON.stringify({ server, key, email, account }) });
    return { email, account };
  }

  async function local() {
    const [logs, rows, state] = await Promise.all([
      store.all("logs"),
      store.get("library", "Local"),
      store.get("library", NAME),
    ]);
    return {
      rides: Object.fromEntries(logs.map(({ log }) => [log.id, log])),
      workouts: rows ?? {},
      state: state ?? null,
    };
  }

  /** Only what changed, all at once. null removes a workout or a ride. */
  async function apply({ workouts = {}, rides = {}, state }: Body) {
    const changes: Change[] = [];
    if (Object.keys(workouts).length) {
      const rows: Record<string, Row> = { ...(await store.get("library", "Local")) };
      for (const [id, row] of Object.entries<Row | null>(workouts))
        if (row) rows[id] = row;
        else delete rows[id];
      changes.push({ table: "library", key: "Local", value: rows });
    }
    const gone = Object.keys(rides).filter((id) => !rides[id]);
    if (gone.length) changes.push(...(await removeRides(store, gone)));
    for (const [id, log] of Object.entries(rides)) {
      if (!log) continue;
      const [data, entry] = await Promise.all([store.get("rides", id), store.get("logs", id)]);
      if (!data || !entry) continue;
      changes.push(
        { table: "rides", key: id, value: { ...data, log } },
        { table: "logs", key: id, value: { ...entry, log } },
      );
    }
    if (state) changes.push({ table: "library", key: NAME, value: state });
    await store.write(changes);
  }

  async function send(id: string) {
    const data = await store.get("rides", id);
    if (!data) throw new Refusal("A ride is missing on this phone");
    const { samples, workout } = data;
    await request("PUT", "/v1/recordings/" + id, {
      dataType: "file",
      data: await pack({ samples, workout }),
      headers: { "Content-Type": "application/gzip" },
    });
  }

  /** Whether the ride is here now. One that can't be read is left out. */
  async function add({ id, log }: Body) {
    let recording: Body | null;
    try {
      const packed = await request("GET", "/v1/recordings/" + id, { responseType: "arraybuffer" });
      recording = await unpack(packed).catch(() => null);
    } catch (e) {
      // It was deleted meanwhile.
      if ((e as { status?: number }).status === 404) return false;
      throw e;
    }
    const ride = recording && readRide({ id, updated: now() * 1000, data: { ...recording, log } });
    if (!ride) return false;
    if (await store.get("logs", id)) return true;
    await store.write([
      { table: "rides", key: id, value: ride.data },
      { table: "logs", key: id, value: { updated: ride.updated, log: ride.data.log } },
      ...(await keepRides(store, [id])),
    ]);
    return true;
  }

  return async function account(body: Body): Promise<unknown> {
    switch (body.action) {
      case "status":
        const { email = null, account = null } = (await saved()) ?? {};
        return { email, account };
      case "create":
        return signIn(body, "/v1/accounts");
      case "sign-in":
        return signIn(body, "/v1/devices");
      case "recover":
        return signIn(body, "/v1/password");
      case "code":
        check(body.server);
        await ask({ server: body.server }, "POST", "/v1/codes", {
          data: { email: body.email, for: body.for },
        });
        return {};
      case "report":
        check(body.server);
        // Without the key: nobody has to know whose error it was.
        await ask({ server: body.server }, "POST", "/v1/faults", { data: body.fault });
        return {};
      case "overview":
        return request("GET", "/v1/account");
      case "remove":
        await request("DELETE", "/v1/devices/" + body.device);
        return {};
      case "password":
        await request("PUT", "/v1/account/password", {
          data: { current: body.current, password: body.password },
        });
        return {};
      case "sign-out":
        // Without a connection the key stays valid, but this phone forgets it.
        await request("DELETE", "/v1/devices/this").catch(() => {});
        break;
      case "delete":
        await request("POST", "/v1/account/delete", { data: { password: body.password } });
        break;
      case "local":
        return local();
      case "apply":
        await apply(body);
        return {};
      case "sync":
        return request("POST", "/v1/sync", { data: { since: body.since, changes: body.changes } });
      case "login":
        const { service, since, login, age } = body;
        // This server can't keep it, so it stays on the phone.
        return request("POST", "/v1/logins/" + service, { data: { since, login, age } }).catch((e) => {
          if (e.status === 404) return {};
          throw e;
        });
      case "send":
        await send(body.id);
        return {};
      case "add":
        return { added: await add(body) };
      default:
        throw new Refusal("Unknown operation");
    }
    await vault.clear({ name: NAME });
    await store.write([{ table: "library", key: NAME }]);
    return {};
  };
}
