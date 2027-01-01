// The script that tells when the account server is down, with a server and a GitHub of its own.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../.github/watch-server.sh", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "aero-watch-"));
const calls = join(dir, "calls");
const skip = process.platform === "win32";
let status = [];
let asked = 0;
const server = createServer((_, res) => void res.writeHead(status[Math.min(asked++, status.length - 1)]).end("{}"));

before(async () => {
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  // Writes down each request, and knows the issue that is open.
  writeFileSync(join(dir, "gh"), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${calls}'\ncase "$*" in *state=open*) printf '%s' "$OPEN";; *assignees/gone*) exit 1;; esac\n`);
  chmodSync(join(dir, "gh"), 0o755);
});
after(() => {
  server.close();
  rmSync(dir, { recursive: true });
});

async function watch(answers, open = "") {
  [status, asked] = [answers, 0];
  rmSync(calls, { force: true });
  const run = spawn("bash", [script], {
    env: { PATH: dir + delimiter + process.env.PATH, SERVER: `http://127.0.0.1:${server.address().port}`, GITHUB_REPOSITORY: "a/b", PEOPLE: "one gone two", WAITS: "0 0", OPEN: open, NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" },
  });
  const code = await new Promise((done) => run.on("exit", done));
  return { code, asked, calls: existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").slice(1) : [] };
}

test("while the server is well, nothing happens", { skip }, async () => {
  assert.deepEqual(await watch([200]), { code: 0, asked: 1, calls: [] });
  // A restart is no reason for an alert.
  assert.deepEqual(await watch([502, 502, 200]), { code: 0, asked: 3, calls: [] });
});
test("one issue opens when the server is down", { skip }, async () => {
  const first = await watch([500]);
  assert.deepEqual([first.code, first.asked], [1, 3]);
  const made = first.calls.filter((call) => !/assignees\//.test(call));
  assert.equal(made.length, 1);
  assert.match(made[0], /^api repos\/a\/b\/issues -f title=The account server is down -f labels\[\]=server down -f assignees\[\]=one -f assignees\[\]=two /);
  assert.deepEqual(await watch([500], "7"), { code: 1, asked: 3, calls: [] });
});
test("the issue closes when the server is back", { skip }, async () => {
  const { code, calls } = await watch([200], "7");
  assert.equal(code, 0);
  assert.match(calls[0], /^api repos\/a\/b\/issues\/7\/comments -f body=It answers again/);
  assert.equal(calls[1], "api -X PATCH repos/a/b/issues/7 -f state=closed --jq .state");
});
