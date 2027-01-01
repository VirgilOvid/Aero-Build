// Keeps the plan in the calendar of Intervals.icu (icuPlan.mjs), for as long as the athlete
// wants it there. The devices of an account send the same, so each one can do it.
import { useEffect, useMemo, useState } from "react";
import { useAccount } from "./account.mjs";
import { eventsOf, lastDay, planned, stateOfPlan, withoutPace } from "./icuPlan.mjs";
import { put, useSaved } from "./saved.mjs";
import { api } from "./services.mjs";

/** Changes come in groups, like a new plan and its runs. */
const SOON = 2000;
const AGAIN = 10 * 60 * 1000;

// One at a time. Otherwise the second one doesn't see what the first one adds.
let last = Promise.resolve();
function send(key, today, plan) {
  const work = async () => {
    const theirs = plan.list.some((w) => w.paced) ? await api("athlete", { key }) : {};
    await api("calendar", { key, day: today, until: lastDay(today), ...eventsOf(plan, theirs) });
    return withoutPace(plan, theirs);
  };
  const mine = last.then(work);
  last = mine.catch(() => {});
  return mine;
}

/** `key` is empty without Intervals.icu. `ready` is false in a ride. The rest is for planned().
 * `icuPlan` is what this device sent: { state, without }. */
export function useIcuPlan({ on, key, ready, today, plans, sessions, days, find, nameOf, rode, profile }) {
  const own = useAccount();
  const [sent] = useSaved("icuPlan");
  const [failed, setFailed] = useState({ problem: "", times: 0 });
  // The account can have a newer plan than this device.
  const may = !!key && ready && (!own.on || own.loaded) && (on || !!sent);
  const { ftp, runPace, swimPace, imperial } = profile;
  const plan = useMemo(() => {
    if (!may) return null;
    const all = planned({ today, plans, days, sessions, find, nameOf, rode, profile });
    return on ? all : { ...all, list: [] };
  }, [may, on, today, plans, days, sessions, find, rode, ftp, runPace, swimPace, imperial]);
  const state = plan && (on ? "" : "off ") + stateOfPlan(plan, today);
  useEffect(() => {
    if (!plan || sent?.state === state) return;
    let current = true;
    const timer = setTimeout(
      () =>
        send(key, today, plan).then(
          (without) => {
            if (!current) return;
            put({ icuPlan: on ? { state, without } : null });
            setFailed({ problem: "", times: 0 });
          },
          (e) => current && setFailed(({ times }) => ({ problem: e.message.replace(/^(Calendar|Athlete) • /, ""), times: times + 1 })),
        ),
      failed.times ? AGAIN : SOON,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [state, key, sent?.state, failed.times]);
  // Another login, or none: nothing of the plan is there yet.
  useEffect(() => () => void (key && put({ icuPlan: null })), [key]);
  return {
    on,
    problem: failed.problem,
    without: on ? sent?.without ?? [] : [],
    /** Turned off, its workouts leave the calendar, also those from another device. */
    turned: (next) => {
      setFailed({ problem: "", times: 0 });
      if (!next) put({ icuPlan: { state: "" } });
    },
  };
}
