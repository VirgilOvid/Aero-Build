// The Android app's coach providers, against the Python ones. Nothing here
// touches the network, and every key is made up.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compatibleEndpoint, createCoach, validate } from "../mobile/coach.ts";
import { createService } from "../mobile/service.ts";

const vectors = JSON.parse(
  readFileSync(new URL("./vectors/coach.json", import.meta.url)),
);
const LIMITS = { disableRedirects: true, connectTimeout: 8000, readTimeout: 25000 };
const said = '{"minutes": 45, "tired": true}';

/** What Capacitor returns: parsed JSON, or the text of any other content type. */
const parsed = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return text.trim() ? text : "";
  }
};
const native = (code, message = "failed") => Object.assign(new Error(message), { code });

function client(answers, { read = parsed, network = { allow: async () => ({ granted: true }) } } = {}) {
  const sent = [];
  const coach = createCoach(async (request) => {
    sent.push(request);
    const answer = answers.shift();
    if (answer === "timeout") throw native("SocketTimeoutException");
    if (answer === "offline") throw native("UnknownHostException");
    if (answer instanceof Error) throw answer;
    if (answer instanceof Promise) return answer;
    return { status: answer[0], data: read(answer[1]) };
  }, network);
  return { coach, sent };
}

for (const [name, read] of [["JSON", parsed], ["text", (text) => text]])
  test(`requests and results match the Python service, for ${name} replies`, async () => {
    const schema = JSON.stringify(vectors.schema);
    const prompt = JSON.stringify(vectors.prompt).slice(1, -1);
    for (const turns of vectors.asks) {
      const answers = [];
      const { coach, sent } = client(answers, { read });
      for (const [body, replies, expected, result] of turns) {
        answers.splice(0, Infinity, ...replies);
        sent.length = 0;
        const label = JSON.stringify([body.provider, body.model, body.endpoint, replies]).slice(0, 300);
        const outcome = await coach(body).catch((e) => e.message);
        assert.deepEqual(outcome, result, label);
        const requests = JSON.parse(
          JSON.stringify(expected).replaceAll('"<SCHEMA>"', schema).replaceAll("<PROMPT>", prompt),
        );
        assert.deepEqual(
          sent,
          requests.map(([method, url, headers, payload]) => ({
            method,
            url,
            headers: payload ? { ...headers, "Content-Type": "application/json" } : headers,
            data: payload ?? undefined,
            ...LIMITS,
          })),
          label,
        );
      }
    }
  });

test("replies are read as in Python", () => {
  for (const [text, expected] of vectors.replies)
    if (typeof expected === "string")
      assert.throws(() => validate(text), { name: "Refusal", message: expected }, text);
    else assert.deepEqual(validate(text), expected, text);
});

test("a long blank reply does not stall the page", () => {
  const start = performance.now();
  assert.throws(() => validate("{" + " ".repeat(500000) + "x"), /answer didn’t work/);
  assert(performance.now() - start < 1000);
});

test("compatible endpoints match the Python service", () => {
  for (const [value, expected] of vectors.endpoints)
    if (expected === null)
      assert.throws(() => compatibleEndpoint(value), /^Refusal: The server address must start/, JSON.stringify(value));
    else assert.equal(compatibleEndpoint(value), expected, JSON.stringify(value));
});

test("plain HTTP goes only to names that the Android configuration lists", () => {
  const config = readFileSync(
    new URL("../android/app/src/main/res/xml/network_security_config.xml", import.meta.url), "utf8",
  );
  const listed = [...config.matchAll(/<domain includeSubdomains="false">(.*)<\/domain>/g)].map((m) => m[1]);
  assert.deepEqual(listed, ["localhost", "127.0.0.1", "[::1]"]);
  assert.match(config, /<base-config cleartextTrafficPermitted="false" \/>/);
  for (const [value, expected] of vectors.endpoints)
    if (expected && /^\W*http:/i.test(value) && URL.canParse(value))
      assert(listed.includes(new URL(value).hostname), value);
});

test("a check-in ends after 30 seconds, and each request after 25", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const pass = async (ms) => {
    await new Promise(setImmediate);
    now += ms;
    t.mock.timers.tick(ms);
    await new Promise(setImmediate);
  };
  const body = { provider: "Gemini", key: "sample", note: "" };
  let listed;
  const { coach, sent } = client([new Promise((done) => (listed = done)), new Promise(() => {})]);
  let outcome;
  coach(body).catch((e) => (outcome = e.message));
  while (!sent.length) await new Promise(setImmediate);
  await pass(24000);
  listed({ status: 200, data: { models: [
    { name: "models/gemini-9-flash", supportedGenerationMethods: ["generateContent"] },
  ] } });
  await pass(0);
  assert.equal(sent.length, 2);
  await pass(5999);
  assert.equal(outcome, undefined);
  await pass(1);
  assert.equal(outcome, "Gemini did not respond in time");
  assert.equal(sent.length, 2);

  outcome = undefined;
  client([new Promise(() => {})]).coach({ ...body, model: "m" }).catch((e) => (outcome = e.message));
  await pass(24999);
  assert.equal(outcome, undefined);
  await pass(1);
  assert.equal(outcome, "Gemini did not respond in time");
});

test("a home server needs Android's permission, which other providers never ask for", async () => {
  const asked = [];
  const network = (granted) => ({ allow: async ({ url }) => (asked.push(url), { granted }) });
  const body = { provider: "Compatible", key: "sample", model: "m", note: "", endpoint: " https://nas.local/v1/ " };
  const good = [200, JSON.stringify({ choices: [{ message: { content: said } }] })];
  assert.equal((await client([good], { network: network(true) }).coach(body)).minutes, 45);
  assert.deepEqual(asked, ["https://nas.local/v1/chat/completions"]);
  // Through a VPN it can work without.
  assert.equal((await client([good], { network: network(false) }).coach(body)).minutes, 45);
  await assert.rejects(
    client(["timeout"], { network: network(false) }).coach(body),
    /^Refusal: Could not reach the home network\. Allow Nearby devices/,
  );
  await assert.rejects(client([[401, ""]], { network: network(false) }).coach(body), /Key not accepted/);
  asked.length = 0;
  for (const provider of ["Gemini", "OpenAI", "Anthropic", "Ollama"])
    await client(["offline"], { network: network(false) })
      .coach({ ...body, provider })
      .then(() => assert.fail(), (e) => assert.match(e.message, new RegExp("^Could not reach " + provider)));
  assert.deepEqual(asked, []);
});

test("no error or log ever contains a key", async (t) => {
  const key = "sk-example-SECRET-0123456789";
  const logged = [];
  for (const level of ["log", "info", "warn", "error", "debug"])
    t.mock.method(console, level, (...all) => logged.push(...all));
  const echo = JSON.stringify({ error: { message: `Incorrect API key provided: ${key}` } });
  const answers = [
    ...[301, 302, 400, 401, 403, 404, 429, 500, 503].map((status) => [status, echo]),
    [200, echo],
    [200, `Incorrect API key provided: ${key}`],
    [200, `{"error": ${key}`],
    [200, JSON.stringify(key)],
    ...[key, `{${key}}`, `["${key}"]`, `{"focus":"${key}","minutes":"${key}"}`].map((text) => [
      200,
      JSON.stringify({
        candidates: [{ content: { parts: [{ text }] } }],
        content: [{ type: "text", text }],
        message: { content: text },
        choices: [{ message: { content: text } }],
      }),
    ]),
    [200, JSON.stringify({ promptFeedback: { blockReason: key } })],
    // The message Android gives for a header it won't send.
    native("IllegalArgumentException", `Unexpected char 0x0a at 3 in header value: ${key}`),
    native("MalformedURLException", `no protocol: ${key}`),
    native("SocketTimeoutException", `failed to connect to ${key}`),
    new Error(key),
    new TypeError(key),
  ];
  const odd = [
    {},
    { model: `../${key}` },
    { endpoint: `https://user:${key}@example.com` },
    { endpoint: `http://${key}.example/?key=${key}` },
    { endpoint: `https://a℀${key}` },
  ];
  let failures = 0;
  for (const provider of ["Gemini", "OpenAI", "Anthropic", "Ollama", "Compatible", "Unknown"])
    for (const model of ["m", ""])
      for (const extra of odd)
        for (const answer of answers) {
          const { coach } = client([answer]);
          const service = createService({}, { coach });
          const body = { provider, model, key, note: key, endpoint: "https://example.com/v1", ...extra };
          await service.call("coach", body).then(
            (reply) => assert.fail(JSON.stringify(reply)),
            (e) => {
              failures++;
              assert.match(e.message, /^Coach • \S/);
              for (const text of [e.message, e.stack, String(e.cause), JSON.stringify(e)])
                assert(!text?.includes("SECRET"), text);
            },
          );
        }
  assert.equal(failures, 6 * 2 * odd.length * answers.length);
  assert.deepEqual(logged, []);
});
