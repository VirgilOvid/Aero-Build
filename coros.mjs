// The connection to COROS: the sign-in, the login that renews itself, and the calls. COROS offers
// it to every app as an MCP server, without an application (docs/coros.md). Both apps use this
// file. What only they can do is behind `service`: a request to COROS, and the way back from the
// browser (coros.py, mobile/coros.ts).
import { COROS, isCoros } from "./shared/coros.ts";

const KEPT = "aero-coros-login";
/** As long as a sign-in there can take, with a password to look up. */
const LONGEST = 15 * 60_000;
const DAY = 86_400_000;
const SCOPE = "openid offline_access mcp.tools";
const PROTOCOL = "2025-11-25";

const plain = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const random = () => plain(crypto.getRandomValues(new Uint8Array(32)));
const parsed = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
export const ENDED = "COROS ended the connection. Connect it again.";

/** The answer to request `id`, from plain JSON or a stream of events. */
export function answerOf({ type = "", text = "" }, id) {
  const parts = /event-stream/i.test(type)
    ? text.split(/\r?\n\r?\n/).map((event) =>
        event
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n"),
      )
    : [text];
  return parts.map(parsed).find((message) => message?.id === id) ?? null;
}

/** What a tool says, as text. */
export const textOf = (result) =>
  (result?.content ?? [])
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");

/** `open` shows a page in the browser, `keep` saves the login or forgets it (null), and `storage`
 * has a sign-in that isn't done. */
export function createCoros({ service, open, keep, storage, version = "", now = Date.now }) {
  let login = null;
  let renewing = null;
  let session = null; // What COROS said hello with
  let count = 0;

  function kept() {
    const one = parsed(storage.getItem(KEPT) ?? "null");
    return one && now() - one.at < LONGEST ? one : null;
  }
  const send = (request) => service({ action: "send", ...request });
  const post = (url, form) =>
    send({
      url,
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams(form).toString(),
    });

  async function take(base, client, { access_token, refresh_token, expires_in }, before = {}) {
    login = {
      ...before,
      base,
      client,
      token: access_token,
      refresh: refresh_token || before.refresh || "",
      until: now() + (expires_in > 0 ? expires_in : 3600) * 1000,
    };
    await keep(login);
  }

  /** The server for this part of the world. */
  async function find() {
    const { status, text } = await send({ url: COROS + "/.well-known/oauth-authorization-server", method: "GET", headers: { Accept: "application/json" } });
    const issuer = status === 200 && parsed(text)?.issuer;
    return typeof issuer === "string" && isCoros(issuer + "/") ? issuer : COROS;
  }

  /** The address to come back to has a new port every time, and COROS wants to know it before. The
   * same name and address get the same number again. */
  async function register(base, back) {
    const { status, text } = await send({
      url: base + "/connect/register",
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_name: "Aero",
        redirect_uris: [back],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        scope: SCOPE,
        token_endpoint_auth_method: "none",
      }),
    });
    const client = parsed(text)?.client_id;
    if (!client) throw Error(`COROS didn’t accept Aero (HTTP ${status}). Try again later.`);
    return client;
  }

  /** Waits for the browser. Android can close Aero meanwhile, and then the new start gets it.
   * Returns whether there is a login now. */
  async function finish() {
    const mine = kept();
    if (!mine) return false;
    const { code } = await service({ action: "wait", state: mine.state });
    // Another sign-in can have begun.
    if (kept()?.state !== mine.state) return false;
    storage.removeItem(KEPT);
    if (!code) return false;
    const { status, text } = await post(mine.base + "/oauth2/token", {
      grant_type: "authorization_code",
      client_id: mine.client,
      code,
      redirect_uri: mine.back,
      code_verifier: mine.verifier,
    });
    const reply = parsed(text);
    if (status !== 200 || !reply?.access_token) throw Error(`COROS didn’t accept the sign-in (HTTP ${status}). Try again.`);
    session = null;
    await take(mine.base, mine.client, reply);
    return true;
  }

  async function signIn() {
    const [state, verifier] = [random(), random()];
    const { back } = await service({ action: "start", state });
    const base = await find();
    const client = await register(base, back);
    storage.setItem(KEPT, JSON.stringify({ base, back, client, state, verifier, at: now() }));
    const challenge = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    await open(
      `${base}/oauth2/authorize?` +
        new URLSearchParams({
          response_type: "code",
          client_id: client,
          redirect_uri: back,
          scope: SCOPE,
          state,
          code_challenge: plain(new Uint8Array(challenge)),
          code_challenge_method: "S256",
          resource: base + "/mcp",
        }),
    );
    return finish();
  }

  /** Each renewal ends the login before it, so there is only one at a time. */
  const renew = () =>
    (renewing ??= (async () => {
      const before = login;
      const { status, text } = await post(before.base + "/oauth2/token", { grant_type: "refresh_token", client_id: before.client, refresh_token: before.refresh });
      // Disconnected meanwhile
      if (login !== before) throw Error(ENDED);
      const reply = parsed(text);
      if (status === 200 && reply?.access_token) return take(before.base, before.client, reply, before);
      if (!/^invalid_(grant|client)$/.test(reply?.error)) throw Error(`COROS didn’t answer (HTTP ${status})`);
      login = session = null;
      await keep(null);
      throw Error(ENDED);
    })().finally(() => {
      renewing = null;
    }));

  async function request(message) {
    const { mcp = login.base + "/mcp", token } = login;
    return send({
      url: mcp,
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(session && { "MCP-Protocol-Version": session.protocol, ...(session.id && { "Mcp-Session-Id": session.id }) }),
      },
      body: JSON.stringify({ jsonrpc: "2.0", ...message }),
    });
  }

  async function rpc(method, params, tries = 2) {
    if (!login) throw Error(ENDED);
    if (login.until - now() < DAY) await renew();
    const id = ++count;
    const reply = await request({ id, method, params });
    const { status, location = "" } = reply;
    if (tries && status === 401) {
      await renew();
      return rpc(method, params, tries - 1);
    }
    // The account is in another part of the world.
    if (tries && status >= 301 && status <= 308 && isCoros(location)) {
      login = { ...login, mcp: location };
      await keep(login);
      return rpc(method, params, tries - 1);
    }
    if (status === 429) throw Error("COROS asks for a pause. Try again later.");
    const message = answerOf(reply, id);
    if (!message) throw Error(status === 200 ? "COROS didn’t answer" : `COROS didn’t answer (HTTP ${status})`);
    if (message.error) throw Error("COROS: " + String(message.error.message ?? message.error.code).slice(0, 200));
    return { ...message, session: reply.session };
  }

  const hello = async () => {
    const { result, session: id } = await rpc("initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "Aero", version } });
    session = { protocol: result?.protocolVersion ?? PROTOCOL, id };
    await request({ method: "notifications/initialized" }).catch(() => {});
  };

  return {
    signIn,
    finish,
    /** The login from the vault */
    use(saved) {
      login = saved ?? null;
      session = null;
    },
    signed: () => !!login,
    async cancel() {
      storage.removeItem(KEPT);
      await service({ action: "cancel" });
    },
    /** Calls a tool, and returns what it says. */
    async tool(name, args) {
      if (!session) await hello();
      const { result } = await rpc("tools/call", { name, arguments: args });
      if (result?.isError) throw Object.assign(Error("COROS: " + textOf(result).trim().split("\n")[0].slice(0, 200)), { refused: true });
      return result;
    },
    /** In the order that COROS asks for. Without a connection, the rider can end it there. */
    async disconnect() {
      await renewing?.catch(() => {});
      const before = login;
      login = session = null;
      if (before) {
        const form = { client_id: before.client, token: before.refresh || before.token, token_type_hint: before.refresh ? "refresh_token" : "access_token" };
        await post(before.base + "/oauth2/revoke", form).catch(() => {});
      }
      await keep(null);
    },
  };
}
