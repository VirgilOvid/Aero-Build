// The connection to COROS in the app: the sign-in, and the look for new workouts once an hour
// (coros.mjs, corosStore.mjs).
import { useEffect, useRef, useState } from "react";
import { ask } from "./Ask.jsx";
import { createCoros } from "./coros.mjs";
import { corosStore, useCorosStore } from "./corosStore.mjs";
import { own } from "./own.mjs";
import { version } from "./package.json";
import { setting } from "./saved.mjs";
import { api } from "./services.mjs";

/** The account that is on this device */
const here = () => setting("account")?.id ?? "";
/** Whether the login belongs to the rider of the account. Another one can have signed in since. */
const mine = () => !setting("account")?.login?.other || corosStore.of() === here();

/** `vault` is there once the saved keys are open, `known` tells the workouts from elsewhere, and
 * `ready` is false during a ride. */
export function useCoros({ vault, ready, known, notify }) {
  const { since, at, rides, progress } = useCorosStore();
  const [signed, setSigned] = useState(false);
  const [joining, setJoining] = useState(false);
  const [problem, setProblem] = useState("");
  const latest = useRef({});
  latest.current = { vault, ready, known };
  const link = useRef(null);
  link.current ??= createCoros({
    service: (body) =>
      api("coros", body).catch((e) => {
        throw Error(e.message.replace(/^Coros • /, ""));
      }),
    open: (url) => window.aero.openLogin(url),
    storage: own,
    version,
    async keep(login) {
      setSigned(!!login);
      await latest.current.vault?.keepCoros(login);
    },
  });

  async function load(all) {
    setProblem("");
    try {
      return await corosStore.load({
        all,
        tool: link.current.tool,
        known: latest.current.known,
        profile: () => setting("profile"),
        stopped: () => !latest.current.ready || !link.current.signed() || !mine(),
      });
    } catch (e) {
      setProblem(e.message);
    }
  }
  /** Does what belongs to a sign-in, and tells what went wrong. */
  async function join(way) {
    setJoining(true);
    try {
      if (!(await way())) return;
      await corosStore.begin(here());
      setJoining(false);
      await load(true);
    } catch (e) {
      notify(e.message);
    } finally {
      setJoining(false);
    }
  }
  const look = () => {
    if (latest.current.ready && link.current.signed() && mine() && corosStore.due()) void load(false);
  };
  useEffect(() => {
    if (!vault) return;
    link.current.use(vault.coros());
    setSigned(link.current.signed());
    // Android can close Aero during the sign-in.
    void join(link.current.finish);
  }, [vault]);
  useEffect(() => {
    if (!ready || !signed) return;
    void corosStore.open().then(look);
    const visible = () => document.visibilityState === "visible" && look();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", visible);
    const timer = setInterval(visible, 10 * 60_000);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", visible);
      clearInterval(timer);
    };
  }, [ready, signed]);

  // With another account on this device, the rider of that one signs in again.
  const linked = signed && mine();
  return {
    /** Whether the saved keys are open, so that a login can be kept */
    on: !!vault,
    signed: linked,
    joining,
    busy: !!progress,
    progress,
    problem,
    at,
    /** The first day from which everything is here */
    since: linked ? since : "",
    rides,
    async signIn() {
      if (await ask("Connect COROS?\n\nAero loads the finished workouts of the last 90 days: sport, time, distance, calories, power, heart rate and cadence. It keeps them on this device and in the Aero account.", "Connect"))
        await join(link.current.signIn);
    },
    cancel: () => void link.current.cancel().catch(() => {}),
    importNow: () => void load(true),
    async disconnect() {
      setProblem("");
      await link.current.disconnect();
      await corosStore.clear();
    },
  };
}
