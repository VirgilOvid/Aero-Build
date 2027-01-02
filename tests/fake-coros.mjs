// COROS with one rider, for the tests: the sign-in, the MCP server and the FIT files of a watch, as
// its documents describe them (docs/coros.md).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Encoder, Profile } from "@garmin/fitsdk";
import { isCoros, isCorosLogin } from "../shared/coros.ts";

export const US = "https://mcpus.coros.com";

/** A FIT file as a watch writes it: one second a row, [power, pulse, cadence]. */
export function fit({ sport = "running", subSport = "generic", start, seconds, meters, rows, more = [] }) {
  const { MesgNum } = Profile;
  const encoder = new Encoder();
  encoder.onMesg(MesgNum.FILE_ID, { type: "activity", manufacturer: "coros", product: 1, timeCreated: new Date(start), serialNumber: 1 });
  (rows ?? Array.from({ length: seconds }, () => [null, 150, 85])).forEach(([power, heartRate, cadence], i) =>
    encoder.onMesg(MesgNum.RECORD, { timestamp: new Date(start + i * 1000), heartRate, cadence, ...(power != null && { power }), positionLat: 1000, positionLong: 2000 }),
  );
  for (const [n, one] of [{ sport, subSport, start, seconds, meters }, ...more].entries())
    encoder.onMesg(MesgNum.SESSION, {
      messageIndex: n, timestamp: new Date(one.start + one.seconds * 1000), startTime: new Date(one.start), sport: one.sport, subSport: one.subSport ?? "generic",
      totalElapsedTime: one.seconds, totalTimerTime: one.seconds, totalDistance: one.meters ?? 0, totalCalories: 400, event: "session", eventType: "stop",
    });
  return encoder.close();
}
const base64 = (bytes) => Buffer.from(bytes).toString("base64");

/** COROS with one rider. `workouts` are { label, sport, start, seconds, file }. */
export function server({ workouts = [], stream = true } = {}) {
  const d = { workouts, stream, clients: new Map(), codes: new Map(), calls: [], tokens: 0, token: "", refresh: "", sent: [], now: Date.parse("2026-12-20T18:00:00Z"), limit: 50 };
  const json = (status, data) => ({ status, type: "application/json", location: "", session: "", text: JSON.stringify(data) });
  const grant = () => {
    d.token = "access-" + ++d.tokens;
    d.refresh = "refresh-" + d.tokens;
    return json(200, { access_token: d.token, refresh_token: d.refresh, token_type: "Bearer", expires_in: 30 * 86400 });
  };
  const words = (ms) => new Date(ms).toISOString().slice(0, 10);
  d.tools = {
    querySportRecords({ startDate, endDate, limit = 20 }) {
      const day = (ms) => words(ms).replaceAll("-", "");
      const found = d.workouts.filter((w) => day(w.start) >= startDate && day(w.start) <= endDate).sort((a, b) => b.start - a.start).slice(0, limit);
      return [{ type: "text", text: [
        `Sport Records — ${startDate} to ${endDate} (${found.length} records)`, "",
        ...found.flatMap((w, i) => [`${i + 1}. Sport(${w.sport ?? 100}) — ${words(w.start)}`, "   Duration: 0:50:00 | Distance: 9.00 km", `   labelId: ${w.label} | sportType: ${w.sport ?? 100}`, `   startTimestamp: ${w.start / 1000} | endTimestamp: ${w.start / 1000 + w.seconds}`, ""]),
      ].join("\n") }];
    },
    downloadActivityFitFiles({ labelId, sportType }) {
      const one = d.workouts.find((w) => w.label === labelId && (w.sport ?? 100) === sportType);
      if (!one?.file) return null;
      return [{ type: "text", text: "1 file" }, { type: "resource", resource: { uri: `coros://fit/${labelId}.fit`, mimeType: "application/octet-stream", blob: base64(one.file) } }];
    },
  };
  /** What the computer and the phone do for the page */
  d.http = ({ url, method, headers, body }) => {
    d.sent.push({ url, method, headers, body });
    assert.ok(isCoros(url), url);
    const { origin, pathname } = new URL(url);
    if (pathname === "/.well-known/oauth-authorization-server") return json(200, { issuer: US });
    assert.equal(origin, d.home ?? US, pathname);
    if (pathname === "/connect/register") {
      const ask = JSON.parse(body);
      const id = "client " + ask.redirect_uris[0];
      d.clients.set(id, ask);
      return json(201, { ...ask, client_id: id });
    }
    if (pathname === "/oauth2/token") {
      const form = Object.fromEntries(new URLSearchParams(body));
      if (form.grant_type === "refresh_token") return form.refresh_token === d.refresh && d.clients.has(form.client_id) ? grant() : json(400, { error: "invalid_grant" });
      const asked = d.codes.get(form.code);
      d.codes.delete(form.code);
      const ok = asked && asked.client_id === form.client_id && asked.redirect_uri === form.redirect_uri && createHash("sha256").update(form.code_verifier).digest("base64url") === asked.code_challenge;
      return ok ? grant() : json(400, { error: "invalid_grant" });
    }
    if (pathname === "/oauth2/revoke") {
      d.revoked = Object.fromEntries(new URLSearchParams(body));
      d.token = d.refresh = "";
      return { ...json(200, {}), text: "" };
    }
    assert.equal(pathname, "/mcp");
    if (d.move) return { ...json(307, {}), location: d.move };
    if (headers.Authorization !== "Bearer " + d.token) return json(401, {});
    const { id, method: what, params } = JSON.parse(body);
    d.calls.push([what, params?.name, params?.arguments]);
    if (id === undefined) return { ...json(202, {}), text: "" };
    const answer = (result) => {
      const text = JSON.stringify({ jsonrpc: "2.0", id, ...result });
      return { status: 200, location: "", session: what === "initialize" ? "s1" : "", ...(d.stream ? { type: "text/event-stream;charset=UTF-8", text: `event: message\nid: 7\ndata: ${text}\n\n` } : { type: "application/json", text }) };
    };
    if (what === "initialize") return answer({ result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "COROS", version: "1" } } });
    assert.deepEqual([headers["MCP-Protocol-Version"], headers["Mcp-Session-Id"]], ["2025-06-18", "s1"]);
    const content = d.tools[params.name]?.(params.arguments);
    return answer(content ? { result: { content, isError: false } } : { result: { content: [{ type: "text", text: "No such activity" }], isError: true } });
  };
  /** The rider allows Aero in the browser. Returns the address that the browser goes back to. */
  d.allow = (url) => {
    assert.ok(isCorosLogin(url));
    const ask = Object.fromEntries(new URL(url).searchParams);
    assert.deepEqual(d.clients.get(ask.client_id).redirect_uris, [ask.redirect_uri]);
    assert.deepEqual([ask.response_type, ask.code_challenge_method, ask.scope, ask.resource], ["code", "S256", "openid offline_access mcp.tools", US + "/mcp"]);
    d.codes.set("c0de", ask);
    return `${ask.redirect_uri}?${new URLSearchParams({ code: "c0de", state: ask.state })}`;
  };
  return d;
}
