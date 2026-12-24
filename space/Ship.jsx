// The Ship tab: the ship, the trip, the atlas, the crew, the stores and the patches. rules.mjs has the rules.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Paintbrush, X } from "lucide-react";
import { title } from "../Desk.jsx";
import { android, haptic } from "../platform.mjs";
import { Art, artSize, Blocks, count, Expedition, Face, Find, Sample, SHIP_SIZE, ShipArt } from "./Art.jsx";
import { atlas, FINDS, scanned } from "./atlas.mjs";
import { CREW, crew, promoted } from "./crew.mjs";
import { SETS } from "./finds.mjs";
import Outposts from "./Outposts.jsx";
import { BUILDINGS } from "./outposts.mjs";
import { KINDS, newPaints, readLook } from "./paint.mjs";
import Paint, { useLook } from "./Paint.jsx";
import { patches } from "./patches.mjs";
import Report from "./Report.jsx";
import { firstYear, years } from "./report.mjs";
import { affordable, blocked, expedition, expeditions, LEVELS, outposts, PARTS, perk, price, shipState, SHIPS, STOPS, voyages, weekState } from "./rules.mjs";
import { STARS } from "./stars.mjs";
import "./space.css";

export const the = (stop) => (["moon", "belt", "oort"].includes(stop.id) ? "the " : "") + stop.name;
export const shortDate = (at) => {
  const year = new Date(at).getFullYear() === new Date().getFullYear() ? undefined : "numeric";
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", year });
};

export const PAGES = [
  ["ship", "Ship"],
  ["trip", "Trip"],
  ["atlas", "Atlas"],
  ["crew", "Crew"],
  ["stores", "Stores"],
  ["patches", "Patches"],
];

export default function Ship({ space, logs, plans, planMeta, today, workoutOf, onGuide, notify }) {
  const [page, setPage] = useState("ship");
  const [reporting, setReporting] = useState(false);
  const { book, now } = space;
  const state = useMemo(() => shipState(book, now), [book, now]);
  const earned = useMemo(() => patches(book, logs), [book, logs]);
  const flown = useMemo(() => expeditions(book), [book]);
  const sky = useMemo(() => atlas(book), [book]);
  const people = useMemo(() => crew(book, logs, workoutOf), [book, logs]);
  const bases = useMemo(() => outposts(book), [book]);
  const canSettle = bases.some((base) => BUILDINGS.some((_, i) => !base.built[i] && affordable(state.has, i, base.number)));
  const aside = {
    ship: "Level " + state.level,
    trip: state.beyond ? `${state.beyond.reached.length} of ${STARS.length} stars` : `Stop ${STOPS.indexOf(state.last) + 1} of ${STOPS.length}`,
    atlas: `${sky.found.length} of ${FINDS.length}`,
    crew: `${people.filter((member) => member.rides).length} of ${CREW.length}`,
    stores: "",
    patches: `${earned.filter((p) => p.at).length + flown.filter((e) => e.times.length).length} of ${earned.length + flown.length}`,
  };
  function open(id) {
    haptic();
    setPage(id);
    setReporting(false);
    window.scrollTo(0, 0);
  }
  const tabs = (
    <nav className="sp-tabs" aria-label="Ship">
      {PAGES.map(([id, name]) => (
        <button
          key={id}
          type="button"
          aria-current={page === id ? "page" : undefined}
          onClick={() => open(id)}
        >
          {name}
          {id === "trip" && (!!state.beyond?.choice.length || canSettle) && <i className="sp-ready" />}
        </button>
      ))}
    </nav>
  );
  return (
    <div className="space" data-pad-content={android ? undefined : ""}>
      <header className="sp-head">
        <h1>{PAGES.find(([id]) => id === page)[1]}</h1>
        {!android && tabs}
        <span className="sp-num">{aside[page]}</span>
      </header>
      {android && tabs}
      {page === "ship" && <Yard state={state} book={book} logs={logs} onBuild={space.build} onBuyPaint={space.buyPaint} onTrip={() => open("trip")} />}
      {page === "trip" && state.beyond && (
        <div className="sp-page sp-voyage">
          <Voyage beyond={state.beyond} flying={flying(state)} planned={planWeeks(planMeta, today)} onDepart={space.depart} />
          <Outposts bases={bases} has={state.has} onBuild={space.settleIn} />
        </div>
      )}
      {page === "trip" && <Trip state={state} book={book} />}
      {page === "atlas" && <Atlas sky={sky} />}
      {page === "crew" && <Crew people={people} />}
      {page === "stores" && (
        <Stores state={state} week={weekState(book, plans, planMeta, today)} book={book} logs={logs} workoutOf={workoutOf} onGuide={onGuide} />
      )}
      {page === "patches" &&
        (reporting ? (
          <Report book={book} logs={logs} notify={notify} onClose={() => setReporting(false)} />
        ) : (
          <Patches
            list={earned}
            flown={flown}
            now={expedition(book, plans, planMeta, today)}
            year={firstYear(years(logs))}
            onReport={() => {
              haptic();
              setReporting(true);
              window.scrollTo(0, 0);
            }}
          />
        ))}
    </div>
  );
}

export function Amount({ name, value, short, label }) {
  return (
    <span className={"sp-amount" + (short ? " sp-short" : "")} aria-label={`${count(value)} ${label ?? name}`} role="img">
      <Art name={name} />
      <span className="sp-num">{count(value)}</span>
    </span>
  );
}

/** How large the ship can be: whole pixels of the screen for every pixel of the drawing.
 * `below` is what the page needs under it. */
export function useScale(stage, below = 0) {
  const [size, setSize] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const { width, height } = stage.current.getBoundingClientRect();
      const dots = window.devicePixelRatio || 1;
      // The pictures have some room above and below the ship.
      const fits = Math.min(width / SHIP_SIZE[0], (height - below) / (SHIP_SIZE[1] - 26));
      setSize(Math.max(1, Math.floor(fits * dots)) / dots);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(stage.current);
    return () => watch.disconnect();
  }, []);
  return size;
}

/** The drawing of what lies ahead. */
export const ahead = ({ next, beyond, last }) => (beyond?.next ? "star-" + beyond.next.id : (next ?? last).id);
/** The ship on the map: the newest one. */
const flying = (state) => SHIPS[state.ships.findLastIndex((ship) => ship.open)].id;

/** How long it takes to the next stop or star. `onTrip` opens the page to choose one. */
export function Eta({ state, onTrip }) {
  const { next, days, beyond } = state;
  if (beyond?.choice.length && onTrip)
    return (
      <button type="button" className="sp-eta" onClick={onTrip}>
        <b className="sp-num">Where to?</b>
        <span>
          Choose the next star <ChevronRight size={14} />
        </span>
      </button>
    );
  return (
    <p className="sp-eta">
      {beyond?.next ? (
        <>
          <b className="sp-num">{beyond.next.left}</b>
          <span>
            {beyond.next.left === 1 ? "week" : "weeks"} to {beyond.next.name}
          </span>
        </>
      ) : !next ? (
        <>
          <b className="sp-num">Arrived</b>
          <span>{(beyond?.reached.at(-1) ?? state.last).name}</span>
        </>
      ) : days == null ? (
        <>
          <b className="sp-num">{next.name}</b>
          <span>Ride to {state.far ? "keep flying" : "launch"}</span>
        </>
      ) : (
        <>
          <b className="sp-num">{count(days)}</b>
          <span>
            {days === 1 ? "day" : "days"} to {the(next)}
          </span>
        </>
      )}
    </p>
  );
}

function Yard({ state, book, logs, onBuild, onBuyPaint, onTrip }) {
  const current = state.ships.findLastIndex((ship) => ship.open);
  const [at, setAt] = useState(current);
  const ship = state.ships[at];
  const [part, setPart] = useState(() => Math.max(0, PARTS.findIndex((_, p) => blocked(state, current, p) === "")));
  const [preview, setPreview] = useState(false);
  const [spark, setSpark] = useState("");
  const [look, setLook] = useLook();
  const [painting, setPainting] = useState(false);
  const [tried, setTried] = useState(null);
  const shown = useMemo(() => (tried ? { ...look, [tried.kind]: tried } : look), [look, tried]);
  useEffect(() => {
    if (!spark) return;
    const timer = setTimeout(() => setSpark(""), 1330);
    return () => clearTimeout(timer);
  }, [spark]);
  const stage = useRef(null);
  const size = useScale(stage, android ? 0 : 64); // As in desk.css
  const why = blocked(state, at, part);
  const level = ship.levels[part];
  const cost = why === "best" ? {} : price(at, part, level + 1);
  // Another ship may have something that can be built.
  const ready = (from, to) => state.ships.slice(from, to).some((s) => PARTS.some((_, p) => !blocked(state, s.index, p)));
  const missing = ["alloy", "crystal"].find((name) => cost[name] > state.has[name]);
  const move = (step) => () => {
    haptic();
    setAt((at + step + SHIPS.length) % SHIPS.length);
    setPreview(false);
    setSpark("");
  };
  return (
    <div className={"sp-yard" + (painting ? " sp-painting" : "")}>
      <div className="sp-has">
        {["fuel", "alloy", "crystal"].map((name) => (
          <Amount key={name} name={name} value={state.has[name]} />
        ))}
      </div>
      <div className="sp-stage" ref={stage}>
        {(state.next || state.beyond?.next) && <Art name={ahead(state)} size={2} className="sp-ahead" />}
        {!!size && (
          <div className={"sp-hull" + (ship.open ? "" : " sp-dark")}>
            <ShipArt
              ship={ship.id}
              built={ship.built}
              levels={ship.levels}
              ghost={preview && !level ? ship.built | (1 << part) : null}
              ghostUp={preview && level && why !== "best" ? part : null}
              look={shown}
              size={size}
              label={ship.name + (ship.count ? ` with ${ship.count} of 6 parts` : "")}
            />
            {spark && <Art name={spark} size={spark === "build" ? 4 : 3} className="sp-spark" />}
          </div>
        )}
        <Eta state={state} onTrip={onTrip} />
        {!painting && (
          <button
            type="button"
            className="sp-to-paint"
            onClick={() => {
              haptic();
              setPreview(false);
              setPainting(true);
            }}
          >
            <Paintbrush size={18} />
            Paint
          </button>
        )}
        <div className="sp-switch">
          <button type="button" aria-label="Previous ship" onClick={move(-1)}>
            <ChevronLeft size={22} />
            {ready(0, at) && <i className="sp-ready" />}
          </button>
          <h2>{ship.name}</h2>
          <button type="button" aria-label="Next ship" onClick={move(1)}>
            <ChevronRight size={22} />
            {ready(at + 1) && <i className="sp-ready" />}
          </button>
        </div>
      </div>
      {painting && (
        <Paint
          book={book}
          logs={logs}
          has={state.has}
          look={look}
          tried={tried}
          onLook={setLook}
          onTry={setTried}
          onBuy={(id) => {
            const done = onBuyPaint(id);
            if (done) setSpark("levelup");
            return done;
          }}
          onClose={() => {
            setTried(null);
            setPainting(false);
          }}
        />
      )}
      {!painting && (
        <div className="sp-build">
          <div className="sp-parts">
            {PARTS.map(({ id, name }, i) => (
              <button
                key={id}
                type="button"
                aria-pressed={part === i}
                aria-label={name + (ship.levels[i] ? `, level ${ship.levels[i]}` : "")}
                className={ship.levels[i] ? "sp-built" : ""}
                onClick={() => {
                  haptic();
                  setPart(i);
                  setPreview(false);
                }}
              >
                <Art name={id} />
                {name}
                {ship.count === PARTS.length && (
                  <span className="sp-level" aria-hidden="true">
                    {LEVELS.map((_, l) => (
                      <i key={l} className={l < ship.levels[i] ? "sp-full" : ""} />
                    ))}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="sp-part">
            <div className="sp-line">
              <h2>{SHIPS[at].parts[part]}</h2>
              {level > 0 && <span>{why === "built" ? "Built" : `Level ${level} of ${LEVELS.length}`}</span>}
            </div>
            <p>{perk(part, level || 1, level && (why === "" || why === "short") ? level + 1 : 0, state.beyond)}</p>
            {why === "built" && <p className="sp-lock">Finish the ship to upgrade it</p>}
            {why === "best" && <p className="sp-lock">{LEVELS.at(-1).name}, the best there is</p>}
            {why === "locked" && <p className="sp-lock">Finish the {SHIPS[at - 1].name} first</p>}
            {(why === "" || why === "short") && (
              <>
                <div className="sp-cost">
                  {["alloy", "crystal"].map((name) => (
                    <Amount key={name} name={name} value={cost[name]} short={cost[name] > state.has[name]} />
                  ))}
                  {level > 0 && <span className="sp-look">{LEVELS[level].name}</span>}
                </div>
                <div className="sp-acts">
                  <button type="button" className="sp-line-button" aria-pressed={preview} onClick={() => setPreview(!preview)}>
                    {preview ? "Previewing" : "Preview"}
                  </button>
                  <button
                    type="button"
                    className="sp-main"
                    disabled={!!why}
                    onClick={() => {
                      if (!onBuild(at, part)) return;
                      haptic("confirm");
                      setPreview(false);
                      const last = level ? level === LEVELS.length - 1 : ship.count === PARTS.length - 1;
                      setSpark(last ? "levelup" : "build");
                    }}
                  >
                    {why ? `Need ${count(cost[missing] - state.has[missing])} more ${missing}` : level ? "Upgrade" : "Build"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Where the stops are on the map, and on which side the name is. It goes up on a phone,
 * and to the right on a computer. */
const [MAP_WIDTH, MAP_HEIGHT] = android ? [412, 1076] : [1080, 540];
const STOP_SIZE = android ? 0.8 : 1;
const MAP = Object.fromEntries(
  STOPS.map(({ id }, i) => {
    const odd = i % 2;
    // Every other stop is on the other side, a little off, so that the way isn't too straight.
    if (android) return [id, [odd ? 298 - (i % 4) * 2 : 98 + (i % 4) * 5, MAP_HEIGHT - 68 - i * 84, odd ? "right" : "left"]];
    return [id, [82 + i * 83, odd ? 180 : 384, odd ? "above" : "below"]];
  }),
);
/** The place of a stop's name: beside its picture, below or above it. */
function nameAt([left, top, side], [width, height]) {
  const x = (STOP_SIZE * width) / 2 + 14,
    y = (STOP_SIZE * height) / 2 + 8;
  return {
    left: { left: left + x, top: top - 18 },
    right: { right: MAP_WIDTH - left + x, top: top - 18, textAlign: "right" },
    below: { left, top: top + y, translate: "-50%", textAlign: "center" },
    above: { left, bottom: MAP_HEIGHT - top + y, translate: "-50%", textAlign: "center" },
  }[side];
}

const Reward = ({ of }) => (
  <>
    <Amount name="alloy" value={of.alloy} label="alloy on arrival" />
    <Amount name="crystal" value={of.crystal} label="crystal on arrival" />
  </>
);

/** How many weeks the plan still has. */
function planWeeks(planMeta, today) {
  const last = Object.keys(planMeta?.dayMeta ?? {}).sort().at(-1);
  return last > today ? Math.round((new Date(last) - new Date(today)) / 604800000) : 0;
}

/** After Alpha Centauri: the way to the next star, or three to choose from. */
function Voyage({ beyond: { reached, next, ahead, choice }, flying, planned, onDepart }) {
  const [picked, setPicked] = useState(null);
  const from = reached.at(-1);
  // The one that takes about as long as the plan.
  const off = (star) => Math.abs(star.weeks - planned);
  const fits = planned >= 6 && choice.length ? choice.reduce((best, star) => (off(star) < off(best) ? star : best)) : null;
  const chosen = choice.find((star) => star.id === picked) ?? fits ?? choice[0];
  const away = (star) => `${star.lightYears} light-years from home`;
  return (
    <>
      {next && (
        <section className="sp-card">
          <div className="sp-way" style={{ "--part": next.part }}>
            <Art name={from ? "star-" + from.id : "centauri"} size={from ? 1 : 0.7} label={from?.name ?? "Alpha Centauri"} />
            <span className="sp-line-ahead">
              <Art name={flying} size={2} label="Ship" />
            </span>
            <Art name={"star-" + next.id} label={next.name} />
          </div>
          <div className="sp-line">
            <h2>{next.name}</h2>
            <span className="sp-num">
              {next.left} {next.left === 1 ? "week" : "weeks"} left
            </span>
          </div>
          <Blocks part={next.part} of={next.weeks} label={`${Math.floor(next.part * 100)}%`} />
          <p>
            {next.fact} {away(next)}.
          </p>
          <div className="sp-has">
            <span>Reward</span>
            <Reward of={next} />
          </div>
        </section>
      )}
      {!!choice.length && (
        <section className="sp-choose">
          <h2>Choose the next star</h2>
          <p>Full weeks fly there.{ahead >= 0.1 && ` ${ahead.toFixed(1)} flown already.`}</p>
          <div role="radiogroup" aria-label="Next star">
            {choice.map((star) => (
              <button key={star.id} type="button" role="radio" aria-checked={star === chosen} onClick={() => (haptic(), setPicked(star.id))}>
                <Art name={"star-" + star.id} />
                <span>
                  <b>{star.name}</b>
                  <strong>
                    {star.weeks} weeks{star === fits && <em>Fits the plan</em>}
                  </strong>
                  <span>{star.fact}</span>
                </span>
                <span className="sp-has">
                  <Reward of={star} />
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="sp-main"
            onClick={() => {
              if (onDepart(chosen.id)) haptic("confirm");
              window.scrollTo(0, 0);
            }}
          >
            Fly to {chosen.name}
          </button>
        </section>
      )}
      {!next && !choice.length && (
        <section className="sp-card">
          <h2>Every star reached</h2>
        </section>
      )}
    </>
  );
}

function Trip({ state, book }) {
  const { last, next, days, progress } = state;
  const path = (stops) => stops.map((stop) => MAP[stop.id].slice(0, 2).join()).join(" ");
  const reached = STOPS.slice(0, STOPS.indexOf(last) + 1);
  const [x, y] = MAP[last.id];
  const [toX, toY] = MAP[(next ?? last).id];
  // Always between the two, and never on top of one or its name.
  const [from, more] = android ? [0.48, 0.22] : [0.3, 0.45];
  const part = from + (state.far ? more * progress : 0);
  const here = [x + (toX - x) * part, y + (toY - y) * part];
  const turn = (Math.atan2(toX - x, y - toY) * 180) / Math.PI - 22.6;
  const map = useRef(null);
  useEffect(() => {
    if (!next) return;
    const top = map.current.getBoundingClientRect().top + here[1];
    if (top > window.innerHeight - 160) window.scrollTo(0, top - window.innerHeight / 2);
  }, []);
  return (
    <>
      {next ? (
        <div className="sp-has sp-next">
          <span>{next.alloy > 0 ? "Reward at " + the(next) : next.name}</span>
          {next.alloy > 0 && <Reward of={next} />}
        </div>
      ) : (
        <h2 className="sp-first">The first trip</h2>
      )}
      <div className="sp-sky">
        <div className="sp-map" ref={map} style={{ width: MAP_WIDTH, height: MAP_HEIGHT }}>
          <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} aria-hidden="true" shapeRendering="crispEdges">
            <polyline points={path(STOPS)} className="sp-ahead-line" />
            <polyline points={path(reached) + (next ? " " + here.join() : "")} className="sp-flown" />
          </svg>
          {STOPS.map((stop) => {
            const [left, top] = MAP[stop.id];
            const done = reached.includes(stop);
            const at = book["stop-" + stop.id]?.at;
            return (
              <React.Fragment key={stop.id}>
                <span className={"sp-stop" + (done || stop === next ? "" : " sp-later")} style={{ left, top }}>
                  <Art name={stop.id} size={STOP_SIZE} />
                </span>
                <p className="sp-stop-name" style={nameAt(MAP[stop.id], artSize(stop.id))}>
                  <b>{stop.name}</b>
                  <span>
                    {stop.id === "earth"
                      ? "Launch"
                      : done
                        ? "Reached" + (at ? " " + shortDate(at) : "")
                        : stop === next
                          ? days == null ? "Next" : `${count(days)} ${days === 1 ? "day" : "days"} away`
                          : ""}
                  </span>
                </p>
              </React.Fragment>
            );
          })}
          {next && (
            <span className="sp-stop" style={{ left: here[0], top: here[1] }}>
              <Art name={flying(state)} size={2} label="Ship" style={{ transform: `rotate(${turn}deg)` }} />
            </span>
          )}
        </div>
      </div>
    </>
  );
}

function Stores({ state, week, book, logs, workoutOf, onGuide }) {
  // The part that needs the least more. Without one, the upgrade that does.
  const all = state.ships
    .filter((ship) => ship.open)
    .flatMap((ship) => PARTS.map((_, p) => ({ ship, p, level: ship.levels[p] })))
    .filter(({ ship, p }) => ["", "short"].includes(blocked(state, ship.index, p)));
  const parts = all.filter((g) => !g.level);
  const goal = (parts.length ? parts : all)
    .map((g) => ({ ...g, cost: price(g.ship.index, g.p, g.level + 1) }))
    .map((g) => ({ ...g, left: Math.max(0, g.cost.alloy - state.has.alloy) + Math.max(0, g.cost.crystal - state.has.crystal) }))
    .sort((a, b) => a.left - b.left)[0];
  const store = (name, title, note, part, aim) => (
    <section className="sp-store">
      <Art name={name} size={2} />
      <div>
        <h2>{title}</h2>
        <p>{note}</p>
      </div>
      <div className="sp-store-has">
        <span className="sp-num">{count(state.has[name])}</span>
        {aim && <span>{aim}</span>}
      </div>
      {part != null && <Blocks part={part} tone={name} />}
    </section>
  );
  const last = logs.find((log) => book["ride-" + log.id]);
  const paid = last && book["ride-" + last.id];
  const workout = last && workoutOf(last.workoutId);
  return (
    <div className="sp-page">
      {store(
        "fuel",
        "Fuel",
        "Easy riding, zones 1 and 2",
        state.next && state.progress,
        state.next ? `${Math.floor(state.progress * 100)}% to ${the(state.next)}` : "for outposts",
      )}
      {store("alloy", "Alloy", "Harder riding, zone 3 and up", goal ? state.has.alloy / goal.cost.alloy : 1, goal && "of " + count(goal.cost.alloy))}
      {store("crystal", "Crystal", "Finished workouts", goal ? state.has.crystal / goal.cost.crystal : 1, goal && "of " + count(goal.cost.crystal))}
      {goal && <p className="sp-note">Next {goal.level ? "upgrade" : "part"}: {goal.ship.parts[goal.p]}</p>}
      <Week week={week} />
      {last && (
        <section className="sp-card">
          <div className="sp-line">
            <h2>Last ride</h2>
            <span>{title(last)}</span>
          </div>
          {workout?.intervals && <Profile intervals={workout.intervals} />}
          <div className="sp-gains">
            {["fuel", "alloy", "crystal"].map((name) => (
              <Gain key={name} name={name} value={paid[name]} />
            ))}
          </div>
        </section>
      )}
      <button type="button" className="sp-line-button sp-how" onClick={onGuide}>
        How it works
      </button>
    </div>
  );
}

const Gain = ({ name, value }) => (
  <span className="sp-amount" role="img" aria-label={`${count(value)} ${name}`}>
    <Art name={name} />
    <span className="sp-num">+{count(value)}</span>
  </span>
);

/** The rides of this week, and what is left to do for its bonus. */
export function Week({ week }) {
  return (
    <section className="sp-card">
      <div className="sp-line">
        <h2>{week.easy ? "Easy week" : "This week"}</h2>
        <span className="sp-num">
          {week.done} of {week.goal}
        </span>
      </div>
      <Blocks part={week.done / week.goal} of={week.goal} tone="week" />
      <p>{week.full ? "Full week. Bonus paid." : week.byPlan ? "Bonus after all planned rides" : "Bonus after three workouts"}</p>
    </section>
  );
}

function Profile({ intervals }) {
  const total = intervals.reduce((n, b) => n + b.durationSec, 0);
  const top = Math.max(100, ...intervals.map((b) => b.pctFtp));
  return (
    <div className="sp-profile" aria-hidden="true">
      {intervals.map((b, i) => (
        <i
          key={i}
          className={b.pctFtp > 75 ? "sp-hard" : ""}
          style={{ flexGrow: b.durationSec / total, height: `${(100 * b.pctFtp) / top}%`, marginRight: b.durationSec > 89 ? 2 : 0 }}
        />
      ))}
    </div>
  );
}

/** The current expedition or the next one, the year's flight report, the patches of all
 * twelve expeditions, and the milestones. */
function Patches({ list, flown, now, year, onReport }) {
  const month = +now.month.slice(5) - 1;
  const day = (key, shift = 0) => shortDate(new Date(key + "T12:00:00").getTime() + shift * 86400000);
  return (
    <div className="sp-page sp-badges">
      <section className="sp-card sp-expedition" aria-label="Expedition">
        {/* With the edge that it will have. */}
        <Expedition index={month} years={flown[month].times.length + !now.earned} />
        <div>
          <h2>{now.name}</h2>
          <p>{now.fact}</p>
          {now.on && !now.earned && (
            <div className="sp-line">
              <Blocks part={now.done / now.goal} of={now.goal} tone="week" label={`${now.done} of ${now.goal} rides`} />
              <span className="sp-num">
                {now.done} of {now.goal}
              </span>
            </div>
          )}
          <p className={now.earned ? "sp-got" : ""}>
            {now.earned
              ? "Patch earned"
              : now.on
                ? `${now.byPlan ? "Planned rides" : "Workouts"} until ${day(now.to, -1)}`
                : `${now.goal} ${now.byPlan ? "planned rides" : "workouts"} from ${day(now.from)}`}
          </p>
        </div>
      </section>
      {year && (
        <button type="button" className="sp-card sp-to-report" onClick={onReport}>
          <Art name="plane" size={2} />
          <h2>Flight report</h2>
          <span className="sp-num">{year}</span>
          <ChevronRight size={18} />
        </button>
      )}
      <h2 className="sp-heading">Expeditions</h2>
      <ul className="sp-flown">
        {flown.map((one, i) => (
          <li key={one.id} className={one.times.length ? "" : "sp-open"} title={one.fact}>
            <Expedition index={i} years={one.times.length} />
            <h3>{one.name}</h3>
            <span>{one.times.map((at) => new Date(at).getFullYear()).join(", ") || new Date(2027, i, 5).toLocaleDateString(undefined, { month: "short" })}</span>
          </li>
        ))}
      </ul>
      <h2 className="sp-heading">Milestones</h2>
      <ul className="sp-patches">
        {list.map((patch) => (
          <li key={patch.id} className={patch.at ? "" : "sp-open"}>
            <Art name={"patch-" + patch.id} />
            <div>
              <h2>{patch.name}</h2>
              <p>{patch.how}</p>
            </div>
            <span>{patch.at ? shortDate(patch.at) : patch.so}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Everything that the rides have found: first the sets that still miss some, the one with
 * the newest find on top. Sets that haven't started are only a line. */
function Atlas({ sky: { found, all, part } }) {
  // The find that is shown large, for each set. At first that's the latest one.
  const [picked, setPicked] = useState({});
  const has = new Map(found.map((find) => [find.id, find]));
  const sets = SETS.map((set) => {
    const finds = found.filter((find) => find.set === set.id);
    return { ...set, latest: finds.at(-1), count: finds.length, full: finds.length === set.finds.length };
  });
  const started = sets.filter((set) => set.latest).sort((a, b) => a.full - b.full || b.latest.turn - a.latest.turn);
  return (
    <div className="sp-page sp-atlas">
      <div className="sp-card sp-scan">
        <div className="sp-line">
          <h2>{all ? "All found" : "Next find"}</h2>
          {!all && <span className="sp-num">{Math.floor(part * 100 + 1e-6)}%</span>}
        </div>
        <Blocks part={part} label={`${Math.round(part * 100)}%`} />
        {!all && <p>A full week finds one.</p>}
      </div>
      {started.map((set) => {
        const shown = has.get(picked[set.id]) ?? set.latest;
        return (
          <section key={set.id} className="sp-set" aria-label={set.name}>
            <div className="sp-line">
              <h2>{set.name}</h2>
              <span>{set.full ? "Complete" : `${set.count} of ${set.finds.length}`}</span>
            </div>
            <div className="sp-shown" aria-live="polite">
              <Find id={shown.id} size={2} />
              <div>
                <h3>{shown.name}</h3>
                <p>{shown.fact}</p>
                <small>{shortDate(shown.at)}</small>
              </div>
            </div>
            <div className="sp-finds">
              {set.finds.map(([id, name]) =>
                has.has(id) ? (
                  <button key={id} type="button" aria-label={name} title={name} aria-pressed={id === shown.id} onClick={() => setPicked({ ...picked, [set.id]: id })}>
                    <Find id={id} />
                  </button>
                ) : (
                  <Find key={id} id={id} className="sp-unknown" />
                ),
              )}
            </div>
          </section>
        );
      })}
      <ul className="sp-later-sets">
        {sets
          .filter((set) => !set.latest)
          .map((set) => (
            <li key={set.id} className="sp-line">
              <h2>{set.name}</h2>
              <span>{set.finds.length} finds</span>
            </li>
          ))}
      </ul>
    </div>
  );
}

/** The six people on board, and what they have been up to. */
function Crew({ people }) {
  const [open, setOpen] = useState(null);
  return (
    <div className="sp-page">
      <p className="sp-note">Each planned ride grows one of them.</p>
      <ul className="sp-crew">
        {people.map(({ id, name, job, type, first, steps, next, left, part }, i) => {
          const latest = steps.at(-1);
          if (!latest)
            return (
              <li key={id} className="sp-member">
                <Face index={i} rank={0} />
                <div>
                  <h2>{job}</h2>
                  <p>Comes with the first {first}</p>
                </div>
              </li>
            );
          return (
            <li key={id}>
              <button type="button" className="sp-member" aria-expanded={open === id} onClick={() => (haptic(), setOpen(open === id ? null : id))}>
                <Face index={i} rank={steps.length} />
                <span>
                  <span className="sp-line">
                    <b>{name}</b>
                    <strong>{latest.name}</strong>
                  </span>
                  <small>
                    {job} · {type}
                  </small>
                  <span className="sp-story">{latest.story}</span>
                  <Blocks part={part} of={16} />
                  <small>{next ? `${left} ${left === 1 ? "ride" : "rides"} to ${next}` : "The highest rank"}</small>
                </span>
              </button>
              {open === id && (
                <ol className="sp-diary">
                  {steps.toReversed().map((step) => (
                    <li key={step.name}>
                      <div className="sp-line">
                        <h3>{step.name}</h3>
                        <span>{shortDate(step.at)}</span>
                      </div>
                      <p>{step.story}</p>
                    </li>
                  ))}
                </ol>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** After a ride: what it paid. */
export function RideBanked({ log, added, note, week, expedition, book, logs, workoutOf, onShip, onDetails, onClose }) {
  const grown = useMemo(() => promoted(book, added, logs, workoutOf), [book, added]);
  const scan = useMemo(() => scanned(book, added), [book, added]);
  const painted = useMemo(() => newPaints(book, added, logs, log), [book, added]);
  const ride = added["ride-" + log.id];
  const bonus = Object.entries(added).find(([id]) => id.startsWith("week-"))?.[1];
  const crate = Object.entries(added).find(([id]) => id.startsWith("crate-"))?.[1];
  const arrived = STOPS.filter((stop) => added["stop-" + stop.id]);
  const beyond = useMemo(() => voyages({ ...book, ...added }), [book, added]);
  const stars = STARS.filter((star) => added["stop-" + star.id]);
  const row = (name, title, note) => (
    <div className="sp-pay">
      <span className="sp-picked">
        <Art name={name} size={2} />
        {ride[name] > 0 && <Art name="pickup" size={2} />}
      </span>
      <div>
        <h2>{title}</h2>
        <p>{note}</p>
      </div>
      <span className="sp-num">+{count(ride[name])}</span>
    </div>
  );
  const extra = (art, title, gains) => (
    <div className="sp-extra" key={title}>
      {art}
      <h2>{title}</h2>
      {["fuel", "alloy", "crystal"].map((name) => gains[name] > 0 && <Gain key={name} name={name} value={gains[name]} />)}
    </div>
  );
  return (
    <div className="space sp-banked" role="dialog" aria-modal="true" aria-label="Ride banked">
      <div className="sp-banked-body">
        <div className="sp-banked-top">
          <div className="sp-line">
            <h1>Ride banked</h1>
            <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
              <X size={22} />
            </button>
          </div>
          <p>{title(log)}</p>
          {note && <p className="sp-said">{note}</p>}
          <Art name="pedaling" size={3} className="sp-loop" />
        </div>
        <div>
          {stars.map((star) => extra(<Art name={"star-" + star.id} size={0.5} />, "Reached " + star.name, star))}
          {scan.news.map((find) => (
            <div className="sp-extra sp-found" key={find.id}>
              <Find id={find.id} size={1.5} />
              <div>
                <h2>Found {find.name}</h2>
                <p>{find.fact}</p>
              </div>
            </div>
          ))}
          {grown.map(({ id, name, steps }) => (
            <div className="sp-extra sp-found" key={id}>
              <Face index={CREW.findIndex((member) => member.id === id)} rank={steps.length} />
              <div>
                <h2>
                  {steps.length === 1 ? "Welcome," : "New rank:"} {steps.at(-1).name} {name}
                </h2>
                <p>{steps.at(-1).story}</p>
              </div>
            </div>
          ))}
          {painted.map((paint) => (
            <div className="sp-extra sp-found" key={paint.id}>
              <Sample kind={paint.kind} look={{ ...readLook(""), [paint.kind]: paint }} size={3} />
              <div>
                <h2>
                  New {KINDS.find(({ id }) => id === paint.kind).one}: {paint.name}
                </h2>
                <p>{paint.goal.how}</p>
              </div>
            </div>
          ))}
          {scan.full.map((set) => extra(<Art name="cheering" />, `Set complete: ${set.name}`, {}))}
          {expeditions(added).map(
            (one, i) =>
              !!one.times.length && (
                <div className="sp-extra sp-found" key={one.id}>
                  <Expedition index={i} years={expeditions({ ...book, ...added })[i].times.length} />
                  <div>
                    <h2>{one.name} patch earned</h2>
                    <p>{one.fact}</p>
                  </div>
                </div>
              ),
          )}
          {row("fuel", "Fuel", "Zones 1 and 2")}
          {row("alloy", "Alloy", "Zone 3 and up")}
          {row(
            "crystal",
            "Crystal",
            ride.crystal
              ? week.byPlan ? "Planned ride finished" : "Workout finished"
              : week.full ? "This week is full" : "For finished workouts",
          )}
          {bonus && extra(<Art name="cheering" />, bonus.easy ? "Easy week done" : "Full week", bonus)}
          {crate && extra(<Art name="crate" />, "Supply crate", crate)}
          {arrived.map((stop) => extra(<Art name={stop.id} size={0.4} />, "Reached " + the(stop), stop))}
          {beyond?.next && ride.crystal > 0 && (
            <div className="sp-extra sp-scanned">
              <h2>To {beyond.next.name}</h2>
              <Blocks part={beyond.next.part} of={12} label={`${Math.floor(beyond.next.part * 100)}%`} />
            </div>
          )}
          {!!beyond?.choice.length && (
            <div className="sp-extra">
              <h2>Next: choose a star on the Trip page</h2>
            </div>
          )}
          {expedition.on && !expedition.earned && ride.crystal > 0 && (
            <div className="sp-extra sp-scanned">
              <h2>{expedition.name}</h2>
              <Blocks part={expedition.done / expedition.goal} of={expedition.goal} tone="week" label={`${expedition.done} of ${expedition.goal} rides`} />
            </div>
          )}
          {!scan.news.length && !scan.all && ride.crystal > 0 && (
            <div className="sp-extra sp-scanned">
              <h2>Next find</h2>
              <Blocks part={scan.part} of={12} label={`${Math.round(scan.part * 100)}%`} />
            </div>
          )}
          {!bonus && <Week week={week} />}
        </div>
      </div>
      <div className="sp-acts">
        <button type="button" className="sp-side" onClick={onDetails}>
          Ride details
        </button>
        <button type="button" className="sp-main" onClick={onShip}>
          Go to ship
        </button>
      </div>
    </div>
  );
}
