// Signs in to Intervals.icu in the phone's browser. The way back goes over a page of Aero's own
// server (server/pages.ts), which opens the app again with the code. Android can close Aero
// meanwhile, so what belongs to the code is saved.
import { authorization } from "./intervals.ts";
import { HOME } from "../shared/keys.ts";
import { ICU_AUTHORIZE, ICU_SCOPE, ICU_TOKEN, keyOf, signedIn } from "../shared/icu.ts";
import type { Http } from "./intervals.ts";
import { Refusal } from "./trainer.ts";

/** The address that opens Aero, as in AndroidManifest.xml */
export const BACK = "app.aero.trainer://intervals";
const RETURN = HOME + "/intervals";
const DISCONNECT = "https://intervals.icu/api/v1/disconnect-app";
const KEPT = "aero-icu-login";
/** As long as a sign-in there can take, with a password to look up. */
const LONGEST = 15 * 60_000;

type Kept = { app: string; state: string; verifier: string; at: number };
type Outcome = { key?: string };

const plain = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const random = () => plain(crypto.getRandomValues(new Uint8Array(32)));

export function createIcuLogin({
  http,
  storage,
  launched,
  now = Date.now,
}: {
  http: Http;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  /** The address that started the app, if one did. */
  launched: () => Promise<string | undefined>;
  now?: () => number;
}) {
  let outcome: Promise<Outcome> | null = null;
  let heard: ((outcome: Promise<Outcome>) => void) | null = null;

  function kept(): Kept | null {
    try {
      const one = JSON.parse(storage.getItem(KEPT) ?? "null") as Kept | null;
      return one && now() - one.at < LONGEST ? one : null;
    } catch {
      return null;
    }
  }
  function forget() {
    storage.removeItem(KEPT);
    outcome = null;
    heard?.(Promise.resolve({}));
    heard = null;
  }

  async function exchange({ app, verifier }: Kept, code: string): Promise<Outcome> {
    const { status, data } = await http({
      url: ICU_TOKEN,
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      data: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: app,
        code,
        code_verifier: verifier,
        redirect_uri: RETURN,
      }).toString(),
      disableRedirects: true,
      connectTimeout: 30000,
      readTimeout: 30000,
    }).catch(() => {
      throw new Refusal("Could not reach Intervals.icu. Check the internet connection.");
    });
    const token = status === 200 && (typeof data === "string" ? JSON.parse(data) : data)?.access_token;
    if (!token || typeof token !== "string") throw new Refusal(`Intervals.icu didn’t accept the sign-in (HTTP ${status}). Try again.`);
    return { key: keyOf(token) };
  }

  return {
    /** An address opened Aero. Only the one that belongs to the last sign-in counts. */
    opened(url: string) {
      const mine = kept();
      if (!mine || !url.startsWith(BACK + "?")) return;
      const back = new URLSearchParams(url.slice(BACK.length));
      const code = back.get("code");
      // A "no" can come back without the state.
      if (back.get("state") !== mine.state && (code || back.has("state"))) return;
      storage.removeItem(KEPT);
      const result = code ? exchange(mine, code) : Promise.resolve({});
      if (heard) heard(result);
      else {
        outcome = result;
        outcome.catch(() => {}); // Whoever asks next hears it.
      }
      heard = null;
    },
    async call(body: Record<string, any>): Promise<object> {
      if (body.action === "start") {
        forget();
        const mine = { app: String(body.app), state: random(), verifier: random(), at: now() };
        storage.setItem(KEPT, JSON.stringify(mine));
        const challenge = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(mine.verifier));
        const ask = new URLSearchParams({
          response_type: "code",
          client_id: mine.app,
          redirect_uri: RETURN,
          scope: ICU_SCOPE,
          state: mine.state,
          code_challenge: plain(new Uint8Array(challenge)),
          code_challenge_method: "S256",
        });
        return { url: `${ICU_AUTHORIZE}?${ask}` };
      }
      if (body.action === "cancel") {
        forget();
        return {};
      }
      if (body.action === "disconnect") {
        // Aero leaves the list of apps there. Without a connection, the rider can do it there.
        if (signedIn(body.key))
          await http({
            url: DISCONNECT,
            method: "DELETE",
            headers: { Authorization: authorization(body.key) },
            disableRedirects: true,
            connectTimeout: 15000,
            readTimeout: 15000,
          }).catch(() => {});
        return {};
      }
      // Android may have closed Aero, and the way back started it again.
      if (!outcome && kept()) this.opened((await launched()) ?? "");
      if (!outcome && kept()) return new Promise((done) => (heard = done));
      const result = outcome ?? {};
      outcome = null;
      return result;
    },
  };
}
