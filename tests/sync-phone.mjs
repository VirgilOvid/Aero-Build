// The phone's side of a sync, for tests/test_sync.py. Reads one JSON command
// per line and answers with one line, so Python can check both sides.
import { createInterface } from "node:readline";
import { createRecords } from "../mobile/records.ts";
import { createSync } from "../mobile/sync.ts";
import { memoryStore } from "./memory-store.mjs";
import { lan } from "./node-lan.mjs";

const port = Number(process.argv[2]);
const store = memoryStore();
const kept = new Map();
const keys = new Map();
const sync = createSync({
  // The app's own port is fixed. Each test has another.
  lan: {
    certificate: (o) => lan.certificate({ ...o, port }),
    request: (o) => lan.request({ ...o, port }),
  },
  network: { allow: async () => ({ granted: true }) },
  vault: {
    get: async ({ name }) => ({ value: keys.get(name) ?? null }),
    set: async ({ name, value }) => void keys.set(name, value),
    clear: async ({ name }) => void keys.delete(name),
  },
  store,
  storage: {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  },
  riding: () => false,
});
const commands = {
  pair: ({ code }) => sync.pair("127.0.0.1", code),
  run: () => sync.run(),
  leave: () => sync.leave().then(() => null),
  write: ({ changes }) => store.write(changes).then(() => null),
  delete: ({ id }) => createRecords(store)({ action: "delete", id }),
  get: ({ table, key }) => store.get(table, key).then((v) => v ?? null),
  keys: ({ table }) => store.keys(table),
};

for await (const line of createInterface({ input: process.stdin })) {
  const { op, ...body } = JSON.parse(line);
  const answer = await commands[op](body).then(
    (value) => ({ value }),
    (e) => ({ error: e.message }),
  );
  console.log(JSON.stringify(answer));
}
