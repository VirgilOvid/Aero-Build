// A phone or a computer with Aero, for server/tests/apps.test.ts: the settings, the
// account and the service of that device, without the screens. Reads one JSON command
// per line and answers with one line.
//   node account-device.mjs phone|computer <server> [folder and python of the computer]
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createAccountService } from "../mobile/account.ts";
import { createCatalog } from "../mobile/catalog.ts";
import { createRecords } from "../mobile/records.ts";
import { createService } from "../mobile/service.ts";
import { memoryStore } from "./memory-store.mjs";

const [kind, server, folder, python] = process.argv.slice(2);
const kept = new Map();
globalThis.window = {};
globalThis.localStorage = {
  getItem: (key) => kept.get(key) ?? null,
  setItem: (key, value) => void kept.set(key, value),
};

function phone() {
  const store = memoryStore();
  const keys = new Map();
  /** Capacitor's client: files are Base64 both ways, and JSON comes parsed. */
  async function http({ url, method, headers, data, dataType, responseType }) {
    const res = await fetch(url.replace("https://aero.test", server), {
      method,
      headers,
      redirect: "manual",
      body:
        data === undefined
          ? undefined
          : dataType === "file"
            ? Buffer.from(data, "base64")
            : JSON.stringify(data),
    });
    const bytes = Buffer.from(await res.arrayBuffer());
    const json = res.headers.get("content-type")?.includes("json");
    return {
      status: res.status,
      data: json
        ? JSON.parse(bytes.toString())
        : responseType === "arraybuffer"
          ? bytes.toString("base64")
          : bytes.toString(),
    };
  }
  return createService(
    {},
    {
      record: createRecords(store),
      catalog: createCatalog(store),
      account: createAccountService({
        http,
        store,
        name: "Pixel",
        vault: {
          get: async ({ name }) => ({ value: keys.get(name) ?? null }),
          set: async ({ name, value }) => void keys.set(name, value),
          clear: async ({ name }) => void keys.delete(name),
        },
      }),
    },
  );
}

/** The Python service, one request at a time. */
function computer() {
  const script = fileURLToPath(new URL("account_service.py", import.meta.url));
  const service = spawn(python, [script], {
    env: { ...process.env, AERO_DATA: folder, AERO_TEST: "1" },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const answers = createInterface({ input: service.stdout })[Symbol.asyncIterator]();
  let last = Promise.resolve();
  return {
    call(op, body) {
      const answer = last.then(async () => {
        service.stdin.write(JSON.stringify({ op, body }) + "\n");
        const { value, error } = JSON.parse((await answers.next()).value);
        if (error) throw Error("Account • " + error);
        return value;
      });
      last = answer.catch(() => {});
      return answer;
    },
    stop: () => service.stdin.end(),
  };
}

const service = kind === "phone" ? phone() : computer();
globalThis.__aeroService = service;
const { api, recordings } = await import("../services.mjs");
const { noteWorkouts, save, setting } = await import("../saved.mjs");
const { createAccount } = await import("../account.mjs");
const account = createAccount({
  call: (body) => {
    if (body.server) body.server = kind === "phone" ? "https://aero.test" : server;
    return api("account", body);
  },
});
/** The login to Intervals.icu in this device's vault. As in Providers.jsx. */
let login = "";
account.keepLogin({ read: () => login, write: async (theirs) => void (login = theirs) });
const rows = async () => (await api("import-files")).rows;

const commands = {
  start: () => account.start(),
  sendCode: (form) => account.sendCode(form),
  signIn: (form) => account.signIn({ way: "in", ...form }).then(() => account.sync()),
  signOut: () => account.signOut(),
  close: ({ password }) => account.close(password),
  overview: () => account.overview(),
  // As in useFaults.js.
  report: ({ fault }) => api("account", { action: "report", server: kind === "phone" ? "https://aero.test" : server, fault }),
  remove: ({ id }) => account.remove(id),
  password: ({ current, password }) => account.changePassword(current, password),
  sync: () => account.sync(),
  login: () => login,
  /** `works` if Intervals.icu takes it. */
  connect: ({ login: mine, works = true }) => {
    if (login !== mine) account.loginChanged(!mine);
    login = mine;
    if (works) account.loginWorks(mine);
  },
  /** It was here before, or the vault lost it: nothing that the rider did. */
  vault: ({ login: mine }) => {
    login = mine;
    if (mine) account.loginWorks(mine);
  },
  pause: ({ on }) => account.pause(on),
  other: ({ email }) => account.other(email),
  info: () => account.info(),
  save: ({ changes }) => save(changes),
  profile: ({ changes }) => save({ profile: { ...setting("profile"), ...changes } }),
  ride: ({ ride }) => recordings("finish", ride.log.id, ride),
  recording: ({ id }) => recordings("get", id),
  logs: () => recordings("logs"),
  /** Without the rider, so without a note for the account. */
  lose: ({ id }) => api("record", { action: "delete", id }),
  delete: ({ id }) => recordings("delete", id),
  import: async ({ files = [], remove = "", save }) => {
    const before = await rows();
    const { rows: after } = await api("import-files", { files, remove, save, ftp: 200 });
    noteWorkouts(before, after);
    return after.map((row) => row.id);
  },
  settings: () => Object.fromEntries(
    ["profile", "favorites", "plans", "planMeta", "account"].map((key) => [key, setting(key)]),
  ),
  workouts: rows,
};

for await (const line of createInterface({ input: process.stdin })) {
  const { op, ...body } = JSON.parse(line);
  const answer = await Promise.resolve()
    .then(() => commands[op](body))
    .then(
      (value) => ({ value: value ?? null }),
      (e) => ({ error: e.message }),
    );
  console.log(JSON.stringify(answer));
}
service.stop?.();
process.exit(0);
