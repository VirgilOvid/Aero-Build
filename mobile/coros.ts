// The phone's part of the connection to COROS (coros.mjs): requests, and the way back from the
// browser. That goes over a page of Aero's own server (server/pages.ts), which opens the app again.
import { HOME } from "../shared/keys.ts";
import { isCoros } from "../shared/coros.ts";
import type { Http } from "./intervals.ts";
import { Refusal } from "./trainer.ts";

/** The address that opens Aero, as in AndroidManifest.xml */
export const BACK = "app.aero.trainer://coros";

/** `launched` is the address that started the app, if one did. */
export function createCorosLink({ http, launched }: { http: Http; launched: () => Promise<string | undefined> }) {
  let arrived = new Map<string, string>(); // The code of each state
  let waiting: { state: string; done: (answer: { code?: string }) => void } | null = null;

  const stop = () => {
    waiting?.done({});
    waiting = null;
  };

  return {
    /** An address opened Aero. coros.mjs only asks for the one that belongs to its sign-in. */
    opened(url: string) {
      if (!url.startsWith(BACK + "?")) return;
      const back = new URLSearchParams(url.slice(BACK.length));
      const state = back.get("state") ?? "";
      const code = back.get("code") ?? "";
      if (waiting?.state !== state) {
        arrived = new Map([[state, code]]);
        return;
      }
      waiting.done(code ? { code } : {});
      waiting = null;
    },
    async call(body: Record<string, any>): Promise<object> {
      if (body.action === "start") {
        stop();
        return { back: HOME + "/coros" };
      }
      if (body.action === "cancel") {
        stop();
        return {};
      }
      if (body.action === "wait") {
        stop();
        // Android may have closed Aero, and the way back started it again.
        if (!arrived.has(body.state)) this.opened((await launched()) ?? "");
        const code = arrived.get(body.state);
        arrived.clear();
        if (code !== undefined) return code ? { code } : {};
        return new Promise((done) => (waiting = { state: body.state, done }));
      }
      if (!isCoros(body.url)) throw new Refusal("Unknown address");
      const { status, data, headers = {} } = await http({
        url: body.url,
        method: body.method,
        headers: body.headers,
        // As an object, which Android writes as JSON again
        data: /json/.test(body.headers?.["Content-Type"] ?? "") ? JSON.parse(body.body) : body.body,
        disableRedirects: true,
        connectTimeout: 30000,
        readTimeout: 60000,
      }).catch(() => {
        throw new Refusal("Could not reach COROS. Check the internet connection.");
      });
      const header = (name: string) => Object.entries(headers).find(([key]) => key?.toLowerCase() === name)?.[1] ?? "";
      return {
        status,
        type: header("content-type"),
        location: header("location"),
        session: header("mcp-session-id"),
        // Android reads JSON by itself.
        text: typeof data === "string" ? data : JSON.stringify(data ?? ""),
      };
    },
  };
}
