// The Outposts page: the places that make cargo (works.mjs), and what the crew brought back.
// Colonies.jsx shows the ones at the stars in the same way. Before both, after some hours, is
// what they made in the meantime.
import React, { useEffect, useRef, useState } from "react";
import { ChevronUp, X, Zap } from "lucide-react";
import { useBack } from "../back.mjs";
import { own } from "../own.mjs";
import { android, haptic } from "../platform.mjs";
import { Art, artSize, Blocks, Building, ColonyArt, count, Face, Machine, Salvage, WORK_SIZE, WorkArt } from "./Art.jsx";
import { CREW } from "./crew.mjs";
import { cost, SIZES, WORLDS } from "./outposts.mjs";
import { affordable, RESOURCES } from "./rules.mjs";
import { GIVES, SALVAGE } from "./salvage.mjs";
import { Amount, useScale } from "./Ship.jsx";
import { DOUBLE, gives, HELP, helps, most, PATHS, PLANT, short, tallest, wayOf, WORKS } from "./works.mjs";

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

/** All places that the rider has reached, and the colonies. */
const everywhere = (works) => [...works.places.filter((spot) => spot.open), ...works.colonies];
/** Whether there's room for somebody without a job. The first machine of a place comes before
 * its people. */
const room = (works, spot, people) => spot.rate > 0 && spot.who === null && people.some(({ who }) => !everywhere(works).some((spot) => spot.who === who));
/** Whether a place has something new for the rider: a machine to build, a way to choose, or
 * room for somebody. */
const fresh = (works, spot, people, cargo = works.cargo) =>
  spot.open && (spot.asks !== null || spot.machines.some((one) => !one.level && one.cost <= cargo) || room(works, spot, people));
/** The same for a colony. Its buildings cost what the ship has on board. */
export const freshColony = (works, colony, people, has) =>
  colony.asks !== null || colony.levels.some((level, i) => !level && affordable(has, i, colony.number)) || room(works, colony, people);
/** The same for all places, and for what the crew brought back. */
export const news = (works, people, finds) => !!works && (!!finds.waiting || works.places.some((spot) => fresh(works, spot, people)));

/** What there is at this very moment: between two looks at the log book it grows evenly. The
 * outposts share their cargo, and a colony has its own. */
export function useCargo(works, now, { cargo, rate } = works) {
  const [time, setTime] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && setTime(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const end = Math.min(Math.max(time, now), works.until);
  return cargo + Math.max(0, end - now) * (rate / HOUR);
}
/** So many digits that it can be seen to grow: 51,432 or 5.612M. */
export const exact = (n) => (n < 1e6 ? count(Math.floor(n)) : short(n, 3));

export const Cargo = ({ value, size = 0.7, low }) => (
  <span className={"sp-amount" + (low ? " sp-short" : "")} role="img" aria-label={value + " cargo"}>
    <Art name="crate" size={size} />
    <span className="sp-num">{value}</span>
  </span>
);

/** Whether the machines run. */
export const Power = ({ works, now }) => (
  <span className={"sp-power" + (works.on ? "" : " sp-short")}>
    <Zap size={16} fill="currentColor" aria-hidden />
    {works.on ? "Until " + untilWhen(works.until, now) : "Off until the next workout"}
  </span>
);

/** A place as large as its button allows. */
const Small = ({ id, side = 40 }) => {
  const name = id === "centauri" || WORKS.some((place) => place.id === id) ? id : "star-" + id;
  return <Art name={name} size={side / Math.max(...artSize(name))} />;
};

const MANY = "aero:space-many";

export default function Works({ works, now, people, beyond, finds, pays, onDecide, ...actions }) {
  const cargo = useCargo(works, now);
  const open = works.places.filter((spot) => spot.open);
  const [at, setAt] = useState(() => (open.find((spot) => fresh(works, spot, people)) ?? open.findLast((spot) => spot.rate) ?? open[0]).id);
  const spot = works.places.find(({ id }) => id === at);
  const can = (spot) => spot.machines.some((one) => one.level && one.cost !== null && one.cost <= cargo);
  return (
    <>
      <div className="sp-has sp-cargo">
        <Cargo value={exact(cargo)} />
        <Power works={works} now={now} />
      </div>
      {finds.find && <Find key={finds.number} {...{ finds, pays, works }} onDecide={onDecide} />}
      {open.length > 1 && (
        <div className="sp-places" role="group" aria-label="Places" data-pad-grid>
          {open.map((one) => (
            <button
              key={one.id}
              type="button"
              aria-label={one.name}
              title={one.name}
              aria-pressed={one.id === at}
              onClick={() => {
                haptic();
                setAt(one.id);
              }}
            >
              <Small id={one.id} />
              {fresh(works, one, people, cargo) ? <i className="sp-ready" /> : can(one) && <ChevronUp className="sp-can" size={14} strokeWidth={4} aria-label="Upgrade ready" />}
            </button>
          ))}
        </div>
      )}
      <Place key={at} {...{ works, spot, cargo, now, people, beyond }} {...actions} />
    </>
  );
}

/** Two ways, of which the rider picks one. */
const Two = ({ title, children, ways, onPick }) => (
  <section className="sp-two" aria-label={title}>
    {children}
    <div className="sp-ways">
      {ways.map(({ name, note, gain }, way) => (
        <button
          key={name}
          type="button"
          onClick={() => {
            if (onPick(way)) haptic("confirm");
          }}
        >
          <b>{name}</b>
          {gain ?? <span>{note}</span>}
        </button>
      ))}
    </div>
  </section>
);

/** What somebody of the crew brought back, and what can become of it. */
function Find({ finds: { find, waiting }, pays, works, onDecide }) {
  const gain = (gives) => {
    const { alloy, crystal, hours, days, boost } = GIVES[gives](pays);
    const [art, value, label] = alloy
      ? ["alloy", alloy, "alloy"]
      : crystal
        ? ["crystal", crystal, "crystal"]
        : days
          ? ["power", days + " days", "of power"]
          : ["crate", hours ? short(hours * works.rate) : boost + "%", hours ? "cargo" : "more cargo, for good"];
    return (
      <span className="sp-amount" role="img" aria-label={`Plus ${value} ${label}`} title={label}>
        <Art name={art} size={art === "crate" ? 0.6 : 0.75} />
        <span className="sp-num">+{value}</span>
      </span>
    );
  };
  return (
    <Two title="Crew find" ways={find.ways.map(([name, gives]) => ({ name, gain: gain(gives) }))} onPick={onDecide}>
      <div className="sp-brought">
        <Salvage index={SALVAGE.indexOf(find)} />
        <div>
          <p>Crew find{waiting > 1 && ` · 1 of ${waiting}`}</p>
          <h2>{find.name}</h2>
        </div>
      </div>
    </Two>
  );
}

/** An outpost or a colony: its picture, its machines and who works there. */
export function Place({ works, spot, cargo, now, people, beyond, has, onUpgrade, onSend, onChoose, onBuild }) {
  const colony = spot.number !== undefined;
  const Picture = colony ? ColonyArt : WorkArt;
  const view = useRef(null);
  const size = useScale(view, 0, WORK_SIZE);
  const [spark, setSpark] = useState(null);
  const [many, setMany] = useState(() => own.getItem(MANY) === "1");
  useEffect(() => {
    if (!spark) return;
    const timer = setTimeout(() => setSpark(null), 600);
    return () => clearTimeout(timer);
  }, [spark]);
  const next = colony && SIZES[spot.size + 1];
  const times = (n) => "×" + +n.toFixed(1);
  const world = colony && WORLDS[spot.world];
  const tags = [
    world?.note && { name: `${world.name}: ${world.note.toLowerCase()}` },
    colony && spot.known >= 1.05 && { name: "Experience " + times(spot.known), note: "From every level at home and at earlier colonies" },
    colony && spot.ground > 1 && { name: "Rich ground ×" + spot.ground, note: "Far stars have better ground" },
    ...spot.ways.map((way, path) => way !== null && { ...wayOf(path, way, colony), racing: path === 0 && way === 1 && works.race }),
  ].filter(Boolean);
  return (
    <section className={"sp-work" + (colony ? " sp-colony" : "")} aria-label={(colony ? "Colony at " : "Outpost at ") + spot.name}>
      <div className="sp-view" ref={view}>
        {!!size && <Picture place={spot} on={works.on} spark={spark} size={size} />}
      </div>
      <div className="sp-about">
        <div className="sp-line sp-work-name">
          <h2>{spot.name}</h2>
          <span>{spot.rate > 0 && `${short(spot.rate)} cargo an hour`}</span>
        </div>
        {colony && (
          <div className="sp-grows">
            <b>{SIZES[spot.size].name}</b>
            {next && (
              <>
                <Blocks part={(spot.total - SIZES[spot.size].from) / (next.from - SIZES[spot.size].from)} of={10} tone="week" label={`${spot.total} of ${next.from} levels`} />
                <span>{next.name}</span>
              </>
            )}
          </div>
        )}
        {!!tags.length && (
          <p className="sp-took">
            {tags.map(({ name, note, racing }) => (
              <span key={name} title={note} className={racing ? "sp-on" : ""}>
                {name}
                {racing && " ×2 until " + untilWhen(racing, now)}
              </span>
            ))}
          </p>
        )}
      </div>
      {spot.asks !== null && (
        <Two title="Choose one" ways={PATHS[spot.asks].ways.map((_, way) => wayOf(spot.asks, way, colony))} onPick={(way) => onChoose(spot.id, way)}>
          <h2>Choose one</h2>
        </Two>
      )}
      <ul className="sp-machines">
        {spot.machines.map((one, machine) => (
          <Machinery
            key={one.name}
            {...{ works, spot, colony, one, machine, cargo, now, beyond, has, many }}
            onBuy={() => {
              const first = colony && !one.level;
              if (!(first ? onBuild(spot.id, machine) : onUpgrade(spot.id, machine, many))) return;
              haptic("confirm");
              const level = one.level + (many && !first ? one.many : 1);
              setSpark({ machine, level, up: Math.floor(level / DOUBLE) > Math.floor(one.level / DOUBLE) && !isHelp(colony, machine) });
            }}
          />
        ))}
      </ul>
      {(many || spot.machines.some((one) => one.many > 1)) && (
        <label className="sp-many">
          <span>Buy max</span>
          <input
            type="checkbox"
            className="switch"
            checked={many}
            onChange={() => {
              haptic();
              setMany(!many);
              try {
                own.setItem(MANY, many ? "" : "1");
              } catch {}
            }}
          />
        </label>
      )}
      {spot.rate > 0 && !!people.length && <Worker {...{ works, spot, people, onSend }} />}
    </section>
  );
}
const isHelp = (colony, machine) => (colony ? machine >= PLANT : machine === HELP);

/** One machine or building with its level, and what the next one costs. */
function Machinery({ works, spot, colony, one, machine, cargo, now, beyond, has, many, onBuy }) {
  const { name, level } = one;
  // The first level of a building needs what the ship has on board.
  const first = colony && !level;
  const price = first && cost(machine, spot.number);
  const missing = first && [...RESOURCES].reverse().find((name) => price[name] > has[name]);
  const all = many && one.many > 1;
  const cargoPrice = all ? one.sum : one.cost;
  const wait = (one.cost - cargo) / (colony ? spot.rate : works.rate);
  const left = !first && one.cost > cargo && works.on && now + wait * HOUR < works.until ? "In " + span(wait) : null;
  const helping = isHelp(colony, machine);
  const next = one.cost !== null && level + 1;
  const what = first ? (price.fuel ? null : "Free") : cargoPrice ? short(cargoPrice) + " cargo" : "free";
  return (
    <li>
      {colony ? <Building number={spot.number} building={machine} className={level ? "" : "sp-plan"} /> : <Machine place={spot.index} machine={machine} className={level ? "" : "sp-plan"} />}
      <div>
        <h3>{name}</h3>
        <p>
          {helping
            ? colony
              ? gives(machine, level, level ? next : 1, spot.world)
              : helps(spot.index, level, next, beyond)
            : level
              ? `Level ${level} · ${short(one.makes)}/h`
              : `+${short(one.more)}/h`}
        </p>
        {level > 0 && <Levels most={(colony ? tallest : most)(machine)} level={level} helping={helping} />}
        {first && !!price.fuel && (
          <div className="sp-price">
            {RESOURCES.map((name) => (
              <Amount key={name} name={name} value={price[name]} short={price[name] > has[name]} />
            ))}
          </div>
        )}
      </div>
      {!first && one.cost === null ? (
        <span className="sp-top">Best</span>
      ) : (
        <button
          type="button"
          className="sp-buy"
          disabled={first ? !!missing : one.cost > cargo}
          aria-label={[`${level ? "Upgrade" : "Build"} ${name}`, what?.toLowerCase(), all && `${one.many} levels`].filter(Boolean).join(", ")}
          onClick={onBuy}
        >
          {left ?? (level ? "Upgrade" + (all ? " ×" + one.many : "") : "Build")}
          {first ? !price.fuel && <span className="sp-num">Free</span> : cargoPrice ? <Cargo value={short(cargoPrice)} size={0.5} low={one.cost > cargo} /> : <span className="sp-num">Free</span>}
        </button>
      )}
    </li>
  );
}

/** The levels until a machine makes twice as much, or all of them. */
function Levels({ most, level, helping }) {
  if (helping) return <Blocks part={level / most} of={most} tone="week" label={`${level} of ${most}`} />;
  if (level === most) return null;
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
            const job = everywhere(works).find((place) => place.who === one);
            return (
              <li key={one}>
                <button
                  type="button"
                  aria-pressed={one === who}
                  onClick={() => {
                    haptic();
                    setChoosing(false);
                    if (one !== who) onSend(one, spot.id);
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

/** The places and colonies that made something since the last visit, the newest colony first. */
export const madeBy = (works) => [...works.colonies.toReversed(), ...works.places].filter((spot) => spot.made >= 1);

/** What the outposts made since the rider's last visit. */
export function Away({ works, since, now, week, onOpen, onClose }) {
  const made = madeBy(works);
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
              {week.done} of {week.goal} rides this week
            </span>
            <Power works={works} now={now} />
          </div>
          <div className="sp-acts">
            <button type="button" className="sp-side" onClick={onClose}>
              Ship
            </button>
            {/* Where the newest things are. */}
            <button type="button" className="sp-main" onClick={() => onOpen(works.colonies.length ? "colonies" : "outposts")}>
              Go to {works.colonies.length ? "colonies" : "outposts"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
