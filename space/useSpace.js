// Keeps the log book of the space game (rules.mjs) up to date: pays rides that aren't in
// it yet, also those from the rider's other devices, and notes stops that were reached.
// Until the game is on (on.jsx), `ready` stays false and none of this runs.
import { useCallback, useEffect, useRef, useState } from "react";
import { save, setting, useSaved } from "../saved.mjs";
import { recordings } from "../services.mjs";
import { seat } from "./crew.mjs";
import { buyPaint } from "./paint.mjs";
import { build, depart, firstDay, GUIDE, HEAD_START, rideWork, settle, settleIn, STOPS, weekGoal, weekStart } from "./rules.mjs";
import { STARS } from "./stars.mjs";
import { dayKey } from "../training.mjs";
import { send, upgrade } from "./works.mjs";

/** A ride as the rules want it. */
function toRide(log, workout, work, { plans, planMeta }) {
  // A trainer test isn't training. Without a workout, twenty minutes are a ride.
  const minutes = workout?.isTrainerTest ? Infinity : workout?.isRampTest ? 0 : (workout?.durationMin ?? 20);
  const { easy } = weekGoal(weekStart(log.dateLabel), plans, planMeta);
  return { id: log.id, day: log.dateLabel, start: log.start, seconds: log.seconds, minutes, work, crew: seat(workout, easy) };
}

export function useSpace({ ready, logs, plans, planMeta, today, ftp, onArrival }) {
  const [book] = useSaved("space");
  const [now, setNow] = useState(Date.now);
  const latest = useRef();
  latest.current = { logs, plans, planMeta, ftp, onArrival };
  const busy = useRef(null);

  /** Adds what is missing. Whatever was saved meanwhile stays. */
  const add = useCallback((rides) => {
    const { plans, planMeta } = latest.current;
    const old = setting("space");
    const added = settle(old, { rides, plans, planMeta });
    if (Object.keys(added).length) save({ space: { ...old, ...added } });
    return added;
  }, []);
  /** Adds what the rider chose. False if that isn't possible. */
  function write(choose) {
    const old = setting("space");
    const added = choose(old);
    if (!Object.keys(added).length) return false;
    save({ space: { ...old, ...added } });
    setNow(Date.now());
    return true;
  }
  const arrivals = (added) => [...STOPS, ...STARS].filter((stop) => added["stop-" + stop.id]);

  async function payRides() {
    const rides = [];
    const from = firstDay(setting("space")) ?? dayKey(-HEAD_START);
    for (const log of latest.current.logs) {
      if (log.dateLabel < from || setting("space")["ride-" + log.id]) continue;
      const ride = await recordings("get", log.id).catch(() => null);
      const work = ride?.samples?.length && !(log.outside && log.avgWatts == null)
        ? rideWork(ride.samples, log.ftp || latest.current.ftp, ride.workout)
        : { fuel: log.seconds / 30, alloy: 0 };
      rides.push(toRide(log, ride?.workout, work, latest.current));
    }
    const [arrived] = arrivals(add(rides)).slice(-1);
    if (arrived) latest.current.onArrival(arrived);
  }
  useEffect(() => {
    if (!ready) return;
    // One after the other, or a ride could be read twice.
    busy.current = (busy.current ?? Promise.resolve()).then(payRides).catch((e) => console.error(e));
  }, [ready, logs, plans, planMeta, today, now]);

  // The ship also flies while Aero is open or in the background.
  useEffect(() => {
    if (!ready) return;
    const look = () => document.visibilityState === "visible" && setNow(Date.now());
    const timer = setInterval(look, 60000);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [ready]);

  return {
    book,
    now: Math.max(now, ...Object.values(book).slice(-1).map((entry) => entry.at ?? 0)),
    /** Pays a ride that just ended. Returns what is new in the log book. */
    bank(log, workout, samples) {
      const added = add([toRide(log, workout, rideWork(samples, log.ftp || ftp, workout), { plans, planMeta })]);
      setNow(Date.now());
      return added;
    },
    /** Whether the rider has seen the guide, on any device. */
    met: !!book[GUIDE],
    meet: () => save({ space: { ...setting("space"), [GUIDE]: { at: Date.now() } } }),
    build: (ship, part) => write((book) => build(book, ship, part)),
    depart: (star) => write((book) => depart(book, star)),
    settleIn: (place, building) => write((book) => settleIn(book, place, building)),
    upgrade: (place, machine) => write((book) => upgrade(book, place, machine)),
    send: (who, place) => write((book) => send(book, who, place)),
    buyPaint: (id) => write((book) => buyPaint(book, id)),
  };
}
