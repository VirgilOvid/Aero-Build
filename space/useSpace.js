// Keeps the log book of the space game (rules.mjs) up to date: pays rides that aren't in
// it yet, also those from the rider's other devices and from other apps (others.mjs), and
// notes stops that were reached.
// Until the game is on (on.jsx), `ready` stays false and none of this runs.
import { useCallback, useEffect, useRef, useState } from "react";
import { useAccount } from "../account.mjs";
import { save, setting, useSaved } from "../saved.mjs";
import { recordings } from "../services.mjs";
import { seat } from "./crew.mjs";
import { otherRides } from "./others.mjs";
import { buyPaint } from "./paint.mjs";
import { begin, build, burn, depart, firstDay, GUIDE, HEAD_START, refit, reshape, rideTime, settle, settleIn, shipState, STOPS, takeOff, weekGoal, weekStart } from "./rules.mjs";
import { decide } from "./salvage.mjs";
import { STARS } from "./stars.mjs";
import { dayKey } from "../training.mjs";
import { choose, send, upgrade } from "./works.mjs";

/** A ride as the rules want it. */
function toRide(log, workout, time, { plans, planMeta }) {
  // A trainer test isn't training. Without a workout, twenty minutes are a ride.
  const minutes = workout?.isTrainerTest ? Infinity : workout?.isRampTest ? 0 : (workout?.durationMin ?? 20);
  const { easy } = weekGoal(weekStart(log.dateLabel), plans, planMeta);
  return { id: log.id, day: log.dateLabel, start: log.start, seconds: log.seconds, minutes, time, crew: seat(workout, easy) };
}

/** `others` is what other apps recorded, and `onPaid` gets what of it was paid. */
export function useSpace({ ready, logs, others, plans, planMeta, today, workoutOf, onArrival, onPaid }) {
  const { on, loaded } = useAccount();
  const [book] = useSaved("space");
  const [now, setNow] = useState(Date.now);
  const latest = useRef();
  latest.current = { logs, others, plans, planMeta, onArrival, onPaid, minutesOf: (id) => workoutOf(id)?.durationMin ?? 60 };
  const busy = useRef(null);

  /** Adds what is missing. Whatever was saved meanwhile stays. */
  const add = useCallback((rides) => {
    const { plans, planMeta, minutesOf } = latest.current;
    const old = setting("space");
    const added = settle(old, { rides, plans, planMeta, minutesOf });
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

  const arrive = (added) => {
    const [arrived] = arrivals(added).slice(-1);
    if (arrived) latest.current.onArrival(arrived);
  };
  async function payRides() {
    const rides = [];
    const from = firstDay(setting("space")) ?? dayKey(-HEAD_START);
    for (const log of latest.current.logs) {
      if (log.dateLabel < from || setting("space")["ride-" + log.id]) continue;
      const ride = await recordings("get", log.id).catch(() => null);
      const time = ride?.samples?.length ? rideTime(ride.samples) : log.seconds;
      rides.push(toRide(log, ride?.workout, time, latest.current));
    }
    // What the rider's other devices have paid comes first, or it could be paid twice.
    if (!on || loaded)
      for (const ride of otherRides({ ...latest.current.others, book: setting("space"), plans: latest.current.plans, planMeta: latest.current.planMeta }))
        if (ride.day >= from && !setting("space")["ride-" + ride.id]) rides.push(ride);
    const added = add(rides);
    const paid = rides.filter((ride) => ride.sport !== undefined && added["ride-" + ride.id]);
    if (paid.length) latest.current.onPaid(paid.map((ride) => ({ ...added["ride-" + ride.id], name: ride.name })));
    arrive(added);
  }
  useEffect(() => {
    if (!ready) return;
    // One after the other, or a ride could be read twice.
    busy.current = (busy.current ?? Promise.resolve()).then(payRides).catch((e) => console.error(e));
  }, [ready, logs, others, on, loaded, plans, planMeta, today, now]);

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
      const added = add([toRide(log, workout, rideTime(samples), { plans, planMeta })]);
      setNow(Date.now());
      return added;
    },
    /** Whether the rider has seen the guide, on any device. */
    met: !!book[GUIDE],
    meet: () => save({ space: { ...setting("space"), [GUIDE]: { at: Date.now() } } }),
    build: (ship, part) => write((book) => build(book, ship, part)),
    refit: (ship, path, step) => write((book) => refit(book, ship, path, step)),
    takeOff: (ship) => write((book) => takeOff(book, ship)),
    reshape: (ship, path, step) => write((book) => reshape(book, ship, path, step)),
    depart: (star) => write((book) => depart(book, star)),
    begin: (id) => write((book) => begin(book, id)),
    burn: () => write((book) => burn(book)),
    settleIn: (place, building) => write((book) => settleIn(book, place, building)),
    upgrade: (place, machine, all) => write((book) => upgrade(book, place, machine, all)),
    choose: (place, way) => write((book) => choose(book, place, way)),
    send: (who, place) => write((book) => send(book, who, place)),
    decide: (way) => write((book) => decide(book, way, shipState(book).pays)),
    buyPaint: (id) => write((book) => buyPaint(book, id)),
  };
}
