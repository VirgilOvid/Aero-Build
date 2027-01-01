import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createFaults } from "../faults.mjs";
import { describe, describePython, isNoise, systemOf } from "../shared/faults.ts";
import { Faults } from "../desktop/faults.ts";


const error = (name, message, stack = "") => Object.assign(new Error(message), { name, stack: `${name}: ${message}\n${stack}` });
const STACK = `    at SportLibrary (http://127.0.0.1:18732/assets/App-BXpxFTXp.js:12:3456)
    at async Object.save (http://127.0.0.1:18732/assets/index-VBrnuOIw.js:1:99)
    at C:\\Users\\Anna Berg\\Aero\\main.js:7:5
    at new Promise (<anonymous>)`;

test("a report says where Aero failed", () => {
  const fault = describe(error("TypeError", "Cannot read properties of undefined (reading 'steps')", STACK), "\n    at Sessions (http://127.0.0.1:18732/assets/App-BXpxFTXp.js:3:4)\n    at div");
  assert.deepEqual(fault, {
    kind: "TypeError",
    text: "Cannot read properties of undefined (reading 'steps')",
    place: ["SportLibrary App-BXpxFTXp.js:12:3456", "Object.save index-VBrnuOIw.js:1:99", "main.js:7:5", "Sessions App-BXpxFTXp.js:3:4"],
  });
});
test("a long list of calls leaves room for the components", () => {
  const lines = (name) => Array.from({ length: 20 }, (_, n) => `    at ${name}${n} (a.js:1:${n})`).join("\n");
  const { place } = describe(error("Error", "", lines("call")), lines("Part"));
  assert.deepEqual([place.length, place[5], place[6]], [12, "call5 a.js:1:5", "Part0 a.js:1:0"]);
  assert.equal(describe(error("Error", "", lines("call"))).place.length, 12);
});
test("nothing of the rider's gets into a report", () => {
  for (const [name, message] of [
    ["SyntaxError", 'Unexpected token \'A\', "Anna Berg" is not valid JSON'],
    ["TypeError", "Cannot create property 'x' on string 'Anna Berg'"],
    ["TypeError", "Cannot use 'in' operator to search for 'a' in Anna Berg"],
    ["Error", "No ride for anna@example.com"],
    ["Anna Berg", "x is not a function or Anna Berg"],
    ["Error", "Anna Berg\n    at Anna (Berg.js:1:2)"],
  ]) {
    const fault = JSON.stringify(describe(error(name, message, STACK)));
    assert.doesNotMatch(fault, /Anna|Berg|example/, message);
    assert.match(fault, /SportLibrary/);
  }
  assert.equal(describe(error("Anna Berg", "x is not a function or Anna Berg")).text, "x is not a function");
  for (const odd of [undefined, null, "Anna Berg", 5, {}]) assert.deepEqual(describe(odd), { kind: "Unknown", text: "", place: [] });
});
test("a lost connection is no error of Aero", () => {
  for (const e of [error("TypeError", "Failed to fetch"), error("AbortError", "The user aborted a request."), error("TimeoutError", "signal timed out")]) assert.ok(isNoise(e));
  for (const e of [error("TypeError", "x is not a function"), undefined, "no"]) assert.ok(!isNoise(e));
});
test("an error of the computer's service has its files and functions", () => {
  const output = `old\nTraceback (most recent call last):\n  File "/x/old.py", line 1, in old\nOSError: no\nmore
Traceback (most recent call last):
  File "C:\\Users\\Anna Berg\\aero.py", line 812, in <module>
    asyncio.run(main("Anna"))
  File "/home/anna/trainer.py", line 40, in connect
    raise ValueError(name)
bleak.exc.BleakError: Anna's trainer\n`;
  assert.deepEqual(describePython(output), { kind: "BleakError", text: "", place: ["connect trainer.py:40", "module aero.py:812"] });
  assert.equal(describePython("Killed"), null);
});
test("the system comes from the browser's name", () => {
  const agents = { "Android 16": "Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/143", "iOS 19": "Mozilla/5.0 (iPhone; CPU iPhone OS 19_2 like Mac OS X)", Mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", Windows: "Mozilla/5.0 (Windows NT 10.0)", Linux: "Mozilla/5.0 (X11; Linux x86_64)" };
  for (const [name, agent] of Object.entries(agents)) assert.equal(systemOf(agent), name);
});

function device({ answer = true, online = true, kept = null } = {}) {
  const d = { kept, sent: [], asked: 0, online, answer };
  d.faults = createFaults({
    read: () => d.kept,
    write: (data) => (d.kept = structuredClone(data)),
  });
  d.faults.setup({
    call: async (fault) => {
      if (!d.online) throw Error("Can’t reach the account");
      d.sent.push(fault);
    },
    question: async () => (d.asked++, d.answer),
    about: { version: "0.5.8", app: "phone", system: "Android 16" },
  });
  return d;
}
const broken = (name) => error("TypeError", `${name} is not a function`, `    at ${name} (App-1.js:1:2)`);

test("the first error asks once, and each error is one report", async () => {
  const d = device();
  await d.faults.settle();
  assert.equal(d.asked, 0);
  d.faults.note(broken("a"));
  d.faults.note(broken("a"));
  assert.equal(d.sent.length, 0);
  await d.faults.settle();
  assert.equal(d.asked, 1);
  d.faults.note(broken("a"));
  d.faults.note(broken("b"));
  await d.faults.settle();
  assert.equal(d.asked, 1);
  assert.deepEqual(d.sent.map(({ text }) => text), ["a is not a function", "b is not a function"]);
  assert.deepEqual(d.sent[0], { version: "0.5.8", app: "phone", system: "Android 16", kind: "TypeError", text: "a is not a function", place: ["a App-1.js:1:2"] });
  // Also after the next start.
  const again = device({ kept: d.kept });
  again.faults.note(broken("a"));
  await again.faults.settle();
  assert.deepEqual([again.asked, again.sent.length], [0, 0]);
});
test("after a no, nothing is kept until the switch is on", async () => {
  const d = device({ answer: false });
  d.faults.note(broken("a"));
  await d.faults.settle();
  d.faults.note(broken("b"));
  await d.faults.settle();
  assert.deepEqual([d.asked, d.sent.length, d.kept.waiting.length], [1, 0, 0]);
  await d.faults.allow(true);
  d.faults.note(broken("c"));
  await d.faults.settle();
  assert.equal(d.sent.length, 1);
});
test("without a connection, a report waits", async () => {
  const d = device({ online: false });
  for (const name of "abcdefgh") d.faults.note(broken(name));
  await d.faults.settle();
  assert.equal(d.kept.waiting.length, 5);
  d.online = true;
  await d.faults.settle();
  assert.deepEqual([d.sent.length, d.kept.waiting.length, d.asked], [5, 0, 1]);
});
test("a report that the server never takes doesn't stop the others", async () => {
  const d = device();
  d.faults.setup({ call: async (fault) => (/^a /.test(fault.text) ? Promise.reject(Error("Account • Unreadable request")) : d.sent.push(fault)) });
  d.faults.note(broken("a"));
  d.faults.note(broken("b"));
  await d.faults.settle();
  assert.deepEqual([d.sent.length, d.kept.waiting.length], [1, 0]);
});
test("errors of the desktop's own part wait in a file", () => {
  const dir = mkdtempSync(join(tmpdir(), "aero-faults-"));
  const one = new Faults(dir, "0.5.8");
  assert.deepEqual(one.take(), []);
  one.keep(null);
  for (let n = 1; n < 8; n++) one.keep({ kind: "Error", text: "", place: ["x main.js:" + n + ":1"] });
  // After an update, it's still the version that failed.
  const list = new Faults(dir, "0.5.9").take();
  assert.deepEqual(list.map(({ version, place }) => version + " " + place[0]), [3, 4, 5, 6, 7].map((n) => `0.5.8 x main.js:${n}:1`));
  assert.deepEqual(one.take(), []);
  writeFileSync(join(dir, "faults.json"), "{broken");
  assert.deepEqual(one.take(), []);
  rmSync(dir, { recursive: true });
});
