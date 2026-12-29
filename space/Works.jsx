// The Outposts page: the places that make cargo (works.mjs), and the outposts at the stars.
// Before it, after some hours, is what the places made in the meantime.
import React, { useEffect, useRef, useState } from "react";
import { ChevronUp, X, Zap } from "lucide-react";
import { useBack } from "../back.mjs";
import { own } from "../own.mjs";
import { android, haptic } from "../platform.mjs";
import { Art, artSize, Blocks, count, Face, Machine, WORK_SIZE, WorkArt } from "./Art.jsx";
import { CREW } from "./crew.mjs";
import Outposts from "./Outposts.jsx";
import { useScale } from "./Ship.jsx";
import { DOUBLE, HELP, helps, most, short } from "./works.mjs";

const HOUR = 3600000;

/** The day until which there is power, or the time if that's today. */
export function untilWhen(until, now = Date.now()) {
  const day = new Date(until);
  if (day.toDateString() === new Date(now).toDateString()) return day.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return until - now < 6 * 24 * HOUR
    ? day.toLocaleDateString(undefined, { weekday: "long" })
    : day.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
/** 5 h, 2 days. A time to wait is rounded up. */
function span(hours, round = Math.ceil) {
  if (hours < 1) return Math.max(1, round(hours * 60)) + " min";
  return hours < 47.5 ? round(hours) + " h" : round(hours / 24) + " days";
}

/** Whether a place has something new for the rider: a machine to build, or room for somebody
 * without a job. The first machine of a place comes before its people. */
function fresh(works, spot, people, cargo = works.cargo) {
  if (!spot.open) return false;
  const free = people.some(({ who }) => !works.places.some((spot) => spot.who === who));
  return spot.machines.some((one) => !one.level && one.cost <= cargo) || (spot.rate > 0 && spot.who === null && free);
}
/** The same for all places. */
export const news = (works, people) => !!works?.places.some((spot) => fresh(works, spot, people));

/** What there is at this very moment: between two looks at the log book it grows evenly. */
function useCargo(works, now) {
  const [time, setTime] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && setTime(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const end = Math.min(Math.max(time, now), works.until);
  return works.cargo + Math.max(0, end - now) * (works.rate / HOUR);
}
/** So many digits that it can be seen to grow: 51,432 or 5.612M. */
const exact = (n) => (n < 1e6 ? count(Math.floor(n)) : short(n, 3));

const Cargo = ({ value, size = 0.7, low }) => (
  <span className={"sp-amount" + (low ? " sp-short" : "")} role="img" aria-label={value + " cargo"}>
    <Art name="crate" size={size} />
    <span className="sp-num">{value}</span>
  </span>
);

/** Whether the machines run. */
const Power = ({ works, now }) => (
  <span className={"sp-power" + (works.on ? "" : " sp-short")}>
    <Zap size={16} fill="currentColor" aria-hidden />
    {works.on ? "Until " + untilWhen(works.until, now) : "Off until the next workout"}
  </span>
);

/** A place as large as its button allows. */
const Small = ({ id, side = 40 }) => <Art name={id} size={side / Math.max(...artSize(id))} />;

export default function Works({ works, now, people, beyond, bases, has, onUpgrade, onSend, onSettle, settled }) {
  const cargo = useCargo(works, now);
  const open = works.places.filter((spot) => spot.open);
  const [at, setAt] = useState(() => (open.find((spot) => fresh(works, spot, people)) ?? open.findLast((spot) => spot.rate) ?? open[0]).id);
  const spot = works.places.find(({ id }) => id === at);
  const pick = (id) => () => {
    haptic();
    setAt(id);
  };
  const can = (spot) => spot.machines.some((one) => one.level && one.cost !== null && one.cost <= cargo);
  return (
    <>
      <div className="sp-has sp-cargo">
        <Cargo value={exact(cargo)} />
        <Power works={works} now={now} />
      </div>
      {open.length + bases.length > 1 && (
        <div className="sp-places" role="group" aria-label="Places" data-pad-grid>
          {open.map((one) => (
            <button key={one.id} type="button" aria-label={one.name} title={one.name} aria-pressed={one.id === at} onClick={pick(one.id)}>
              <Small id={one.id} />
              {fresh(works, one, people, cargo) ? <i className="sp-ready" /> : can(one) && <ChevronUp className="sp-can" size={14} strokeWidth={4} aria-label="Upgrade ready" />}
            </button>
          ))}
          {!!bases.length && (
            <button type="button" aria-label="Stars" title="Stars" aria-pressed={at === "stars"} onClick={pick("stars")}>
              <Small id="centauri" />
              {settled && <i className="sp-ready" />}
            </button>
          )}
        </div>
      )}
      {spot ? (
        <Place key={at} {...{ works, spot, cargo, now, people, beyond, onUpgrade, onSend }} />
      ) : (
        <div className="sp-page sp-bases">
          <Outposts bases={bases} has={has} onBuild={onSettle} />
        </div>
      )}
    </>
  );
}

function Place({ works, spot, cargo, now, people, beyond, onUpgrade, onSend }) {
  const view = useRef(null);
  const size = useScale(view, 0, WORK_SIZE);
  const [spark, setSpark] = useState(null);
  useEffect(() => {
    if (!spark) return;
    const timer = setTimeout(() => setSpark(null), 600);
    return () => clearTimeout(timer);
  }, [spark]);
  return (
    <section className="sp-work" aria-label={"Outpost at " + spot.name}>
      <div className="sp-view" ref={view}>
        {!!size && <WorkArt place={spot} on={works.on} spark={spark} size={size} />}
      </div>
      <div className="sp-line sp-work-name">
        <h2>{spot.name}</h2>
        <span>{spot.rate > 0 && `${short(spot.rate)} cargo an hour`}</span>
      </div>
      <ul className="sp-machines">
        {spot.machines.map((one, machine) => {
          const { name, level, cost } = one;
          const wait = (cost - cargo) / works.rate;
          const left = cost > cargo && works.on && now + wait * HOUR < works.until ? "In " + span(wait) : null;
          return (
            <li key={name}>
              <Machine place={spot.index} machine={machine} className={level ? "" : "sp-plan"} />
              <div>
                <h3>{name}</h3>
                <p>
                  {machine === HELP
                    ? helps(spot.index, level, cost !== null && level + 1, beyond)
                    : level
                      ? `Level ${level} · ${short(one.makes)}/h`
                      : `+${short(one.more)}/h`}
                </p>
                {level > 0 && <Levels machine={machine} level={level} />}
              </div>
              {cost === null ? (
                <span className="sp-top">Best</span>
              ) : (
                <button
                  type="button"
                  className="sp-buy"
                  disabled={cost > cargo}
                  aria-label={`${level ? "Upgrade" : "Build"} ${name}, ${cost ? short(cost) + " cargo" : "free"}`}
                  onClick={() => {
                    if (!onUpgrade(spot.index, machine)) return;
                    haptic("confirm");
                    setSpark({ machine, level: machine === HELP ? 1 : level + 1 });
                  }}
                >
                  {left ?? (level ? "Upgrade" : "Build")}
                  {cost ? <Cargo value={short(cost)} size={0.5} low={cost > cargo} /> : <span className="sp-num">Free</span>}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {spot.rate > 0 && !!people.length && <Worker {...{ works, spot, people, onSend }} />}
    </section>
  );
}

/** The levels until a machine makes twice as much, or all of them. */
function Levels({ machine, level }) {
  if (machine === HELP) return <Blocks part={level / most(HELP)} of={most(HELP)} tone="week" label={`${level} of ${most(HELP)}`} />;
  if (level === most(machine)) return null;
  const next = (Math.floor(level / DOUBLE) + 1) * DOUBLE;
  return (
    <div className="sp-next" role="img" aria-label={`Twice as much from level ${next} on`} title={`Level ${next}: ×2`}>
      <Blocks part={(level % DOUBLE) / DOUBLE} of={DOUBLE} tone={level % DOUBLE === DOUBLE - 1 ? "crystal" : "fuel"} />
      <b className="sp-num">×2</b>
    </div>
  );
}

/** Who works at a place, and all the others to choose from. */
function Worker({ works, spot, people, onSend }) {
  const [choosing, setChoosing] = useState(false);
  const times = (who) => "×" + +spot.times(who).toFixed(1);
  const { who } = spot;
  return (
    <div className="sp-worker">
      {who === null ? <Face index={0} rank={0} size={0.75} /> : <Face index={who} rank={people.find((one) => one.who === who)?.rank ?? 1} size={0.75} />}
      <div>
        <h3>{who === null ? "Nobody works here" : CREW[who].name + " works here"}</h3>
        <p>{who === null ? "Crew makes more" : times(who) + " cargo"}</p>
      </div>
      <button
        type="button"
        className="sp-line-button"
        aria-expanded={choosing}
        onClick={() => {
          haptic();
          setChoosing(!choosing);
        }}
      >
        {choosing ? "Close" : who === null ? "Choose" : "Change"}
      </button>
      {choosing && (
        <ul className="sp-hands" data-pad-grid>
          {people.map(({ who: one, rank }) => {
            const job = works.places.find((place) => place.who === one);
            return (
              <li key={one}>
                <button
                  type="button"
                  aria-pressed={one === who}
                  onClick={() => {
                    haptic();
                    setChoosing(false);
                    if (one !== who) onSend(one, spot.index);
                  }}
                >
                  <Face index={one} rank={rank} size={0.75} />
                  <b>{CREW[one].name}</b>
                  <span className="sp-num">{times(one)}</span>
                  <small>{job ? job.name : "Free"}</small>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const SEEN = "aero:space-seen";
/** After this long, what was made in the meantime is worth a page. */
const LONG = 6 * HOUR;

/** When the rider was here before, if that's long ago, and what ends it. It's a matter of
 * this device, so it isn't in the log book. */
export function useAway(now) {
  const seen = useRef(undefined);
  if (seen.current === undefined) seen.current = +own.getItem(SEEN) || null;
  const [since, setSince] = useState(() => (seen.current && now - seen.current >= LONG ? seen.current : null));
  useEffect(() => {
    // Also when the page was open in the background all the time.
    if (seen.current && now - seen.current >= LONG) setSince((old) => old ?? seen.current);
    seen.current = now;
    try {
      own.setItem(SEEN, now);
    } catch {}
  }, [now]);
  return [since, () => setSince(null)];
}

/** What the outposts made since the rider's last visit. */
export function Away({ works, since, now, week, onOutposts, onClose }) {
  const made = works.places.filter((spot) => spot.made >= 1);
  const total = made.reduce((sum, spot) => sum + spot.made, 0);
  useBack(true, onClose);
  return (
    <div className="space" data-pad-content={android ? undefined : ""}>
      <header className="sp-head">
        <h1>While away</h1>
        <span className="sp-num">{span((now - since) / HOUR, Math.round)}</span>
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
          <X size={22} />
        </button>
      </header>
      <p className="sp-sum">
        <Art name="crate" size={1.5} />
        <b className="sp-num" aria-label={short(total) + " cargo"}>
          +{exact(total)}
        </b>
      </p>
      <div className="sp-away-page">
        <ul className="sp-away-list">
          {made.map((spot) => (
            <li key={spot.id}>
              <span>
                <Small id={spot.id} side={52} />
              </span>
              <div>
                <h2>{spot.name}</h2>
                {spot.who !== null && <p>{CREW[spot.who].name}</p>}
              </div>
              <b className="sp-num">+{spot.made < 1e6 ? count(Math.floor(spot.made)) : short(spot.made)}</b>
            </li>
          ))}
        </ul>
        <div className="sp-away-end">
          <div className="sp-line">
            <span>
              {week.done} of {week.goal} {week.byPlan ? "planned rides" : "workouts"}
            </span>
            <Power works={works} now={now} />
          </div>
          <div className="sp-acts">
            <button type="button" className="sp-side" onClick={onClose}>
              Ship
            </button>
            <button type="button" className="sp-main" onClick={onOutposts}>
              Go to outposts
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
