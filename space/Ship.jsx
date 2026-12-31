// The Ship tab: the ship, the trip, the outposts, the projects, the colonies, the atlas, the crew, the stores and the patches.
// rules.mjs has the rules.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Paintbrush, Rocket, X } from "lucide-react";
import { title } from "../Desk.jsx";
import { android, haptic } from "../platform.mjs";
import { Art, Blocks, count, Expedition, Face, Find, Salvage, Sample, SHIP_SIZE, ShipArt, Small } from "./Art.jsx";
import { atlas, FINDS, scanned } from "./atlas.mjs";
import { own } from "../own.mjs";
import Colonies from "./Colonies.jsx";
import { CREW, crew, promoted } from "./crew.mjs";
import { SETS } from "./finds.mjs";
import { KINDS, newPaints, readLook } from "./paint.mjs";
import Paint, { useLook } from "./Paint.jsx";
import { patches } from "./patches.mjs";
import Projects, { Built, canBegin } from "./Projects.jsx";
import { projects } from "./projects.mjs";
import { did, nameOf } from "./refits.mjs";
import { canRefit, firstStep, Paths, Step } from "./Refits.jsx";
import Report from "./Report.jsx";
import { withOthers } from "./rides.mjs";
import { firstYear, years } from "./report.mjs";
import { blocked, expedition, expeditions, LEVELS, PARTS, perk, price, refitting, shipState, SHIPS, STOPS, voyages, weekState } from "./rules.mjs";
import { SALVAGE, salvage } from "./salvage.mjs";
import { STARS } from "./stars.mjs";
import Trip from "./Trip.jsx";
import { short, works } from "./works.mjs";
import Works, { Away, freshColony, madeBy, news, untilWhen, useAway } from "./Works.jsx";
import "./space.css";

export const the = (stop) => (["moon", "belt", "oort"].includes(stop.id) ? "the " : "") + stop.name;
export const shortDate = (at) => {
  const year = new Date(at).getFullYear() === new Date().getFullYear() ? undefined : "numeric";
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", year });
};

/** The amounts on the Ship page open Stores. From Outposts on, a page appears with the first
 * thing on it. */
export const PAGES = [
  ["ship", "Ship"],
  ["trip", "Trip"],
  ["outposts", "Outposts"],
  ["projects", "Projects"],
  ["colonies", "Colonies"],
  ["atlas", "Atlas"],
  ["crew", "Crew"],
  ["patches", "Patches"],
  ["stores", "Stores"],
];

const OPENED = "aero:space-pages";
/** The pages that are new to the rider on this device. Those that were there when it was used
 * for the first time are not. */
function useNew(shown) {
  const [known, setKnown] = useState(() => own.getItem(OPENED)?.split(",") ?? shown);
  useEffect(() => {
    try {
      own.setItem(OPENED, known);
    } catch {}
  }, [known]);
  return [(id) => !known.includes(id), (id) => known.includes(id) || setKnown([...known, id])];
}

export default function Ship({ space, logs: rides, plans, planMeta, today, workoutOf, onGuide, notify }) {
  const [page, setPage] = useState("ship");
  const [reporting, setReporting] = useState(false);
  const { book, now } = space;
  const state = useMemo(() => shipState(book, now), [book, now]);
  const logs = useMemo(() => withOthers(book, rides), [book, rides]);
  const earned = useMemo(() => patches(book, logs), [book, logs]);
  const flown = useMemo(() => expeditions(book), [book]);
  const sky = useMemo(() => atlas(book), [book]);
  const people = useMemo(() => crew(book, logs, workoutOf), [book, logs]);
  const finds = useMemo(() => salvage(book), [book]);
  const [since, seen] = useAway(now);
  const work = useMemo(() => works(book, now, since ?? now), [book, now, since]);
  const sites = useMemo(() => projects(book, now), [book, now]);
  // Who can work: everybody aboard.
  const hands = people.flatMap(({ steps }, who) => (steps.length ? [{ who, rank: steps.length }] : []));
  const made = !!since && !!work && madeBy(work).length > 0;
  useEffect(() => {
    if (since && !made) seen();
  }, [since]);
  const medals = earned.filter((p) => p.at).length + flown.filter((e) => e.times.length).length;
  const there = { outposts: work, projects: sites, colonies: work?.colonies.length, atlas: sky.found.length, crew: hands.length, patches: medals, stores: false };
  const shown = PAGES.filter(([id]) => there[id] ?? !(id in there));
  const [isNew, opened] = useNew(shown.map(([id]) => id));
  const ready = {
    trip: state.beyond?.choice.length,
    outposts: news(work, hands, finds),
    projects: canBegin(sites, { ...state.has, cargo: work?.cargo }),
    colonies: work?.colonies.some((colony) => freshColony(work, colony, hands, state.has)),
  };
  const aside = {
    ship: "Level " + state.level,
    trip: state.beyond ? `${state.beyond.reached.length} of ${STARS.length} stars` : `Stop ${STOPS.indexOf(state.last) + 1} of ${STOPS.length}`,
    outposts: work && short(work.rate) + "/h",
    projects: sites && "Level " + sites.list.reduce((sum, { level }) => sum + level, 0),
    colonies: work && `${work.colonies.length} of ${STARS.length + 1}`,
    atlas: `${sky.found.length} of ${FINDS.length}`,
    crew: `${people.filter((member) => member.rides).length} of ${CREW.length}`,
    stores: "",
    patches: `${medals} of ${earned.length + flown.length}`,
  };
  function open(id) {
    haptic();
    setPage(id);
    opened(id);
    setReporting(false);
    window.scrollTo(0, 0);
  }
  // On a narrow phone they don't all fit.
  const bar = useRef(null);
  useEffect(() => {
    const [nav, tab] = [bar.current, bar.current?.querySelector("[aria-current]")];
    if (tab) nav.scrollLeft = tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
  }, [page, made]);
  const tabs = (
    <nav className="sp-tabs" aria-label="Ship" data-pad-grid ref={bar}>
      {shown.map(([id, name]) => (
        <button
          key={id}
          type="button"
          aria-current={page === id || (page === "stores" && id === "ship") ? "page" : undefined}
          onClick={() => open(id)}
        >
          {name}
          {(ready[id] || isNew(id)) && <i className="sp-ready" />}
        </button>
      ))}
    </nav>
  );
  const week = weekState(book, plans, planMeta, today);
  if (made)
    return (
      <Away
        {...{ since, now, week }}
        works={work}
        onClose={seen}
        onOpen={(page) => {
          seen();
          open(page);
        }}
      />
    );
  return (
    <div className="space" data-pad-content={android ? undefined : ""}>
      <header className="sp-head">
        <h1>{PAGES.find(([id]) => id === page)[1]}</h1>
        {!android && tabs}
        <span className="sp-num">{aside[page]}</span>
      </header>
      {android && tabs}
      {page === "ship" && <Yard {...{ state, book, logs, space }} onTrip={() => open("trip")} onStores={() => open("stores")} />}
      {page === "trip" && <Trip state={state} book={book} planned={planWeeks(planMeta, today)} onDepart={space.depart} />}
      {page === "outposts" && work && (
        <Works
          {...{ now, finds }}
          works={work}
          people={hands}
          beyond={state.beyond}
          pays={state.pays}
          onDecide={space.decide}
          onUpgrade={space.upgrade}
          onChoose={space.choose}
          onSend={space.send}
        />
      )}
      {page === "projects" && sites && (
        <Projects projects={sites} works={work} now={now} has={state.has} onBegin={space.begin} onBurn={space.burn} />
      )}
      {page === "colonies" && !!work?.colonies.length && (
        <Colonies
          now={now}
          works={work}
          people={hands}
          has={state.has}
          onBuild={space.settleIn}
          onUpgrade={space.upgrade}
          onChoose={space.choose}
          onSend={space.send}
        />
      )}
      {page === "atlas" && <Atlas sky={sky} />}
      {page === "crew" && <Crew people={people} />}
      {page === "stores" && (
        <Stores state={state} week={week} book={book} logs={logs} onGuide={onGuide} />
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

/** What the button says while something is missing. */
export const needs = (n, name) => `Need ${count(n)} more ${name}`;

/** How large the ship can be: whole pixels of the screen for every pixel of the drawing.
 * `below` is what the page needs under it. The pictures have some room above and below the
 * ship. */
export function useScale(stage, below = 0, [wide, high] = [SHIP_SIZE[0], SHIP_SIZE[1] - 26]) {
  const [size, setSize] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const { width, height } = stage.current.getBoundingClientRect();
      const dots = window.devicePixelRatio || 1;
      const fits = Math.min(width / wide, (height - below) / high);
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

/** How many weeks the plan still has. */
function planWeeks(planMeta, today) {
  const last = Object.keys(planMeta?.dayMeta ?? {}).sort().at(-1);
  return last > today ? Math.round((new Date(last) - new Date(today)) / 604800000) : 0;
}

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
          <span>Train to {state.far ? "keep flying" : "launch"}</span>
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

function Yard({ state, book, logs, space, onTrip, onStores }) {
  // The one that is being built, or else the one that flies.
  const newest = state.ships.findLast((ship) => ship.open);
  const current = (newest.count < PARTS.length ? newest : state.flyer).index;
  const [at, setAt] = useState(current);
  const ship = state.ships[at];
  // A ship with all six parts also has its paths.
  const refittable = (index) => state.ships[index].count === PARTS.length;
  const [onPaths, setOnPaths] = useState(() => {
    const { path, step } = firstStep(state, current);
    const { why, level } = refitting(state, current, path, step);
    return refittable(current) && !why && !level;
  });
  const [step, setStep] = useState(() => firstStep(state, current));
  const paths = onPaths && refittable(at);
  // A step that isn't there yet is a hologram.
  const plan = paths && ship.paths[step.path].step < step.step;
  const shape = paths ? step : ship.form;
  // The first part that can be built now, or else the one to save for.
  const [part, setPart] = useState(() => {
    const { levels } = state.ships[current];
    const ready = PARTS.findIndex((_, p) => blocked(state, current, p) === "");
    return Math.max(0, ready < 0 ? levels.indexOf(0) : ready);
  });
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
  const cost = why === "best" ? {} : price(at, part, level + 1, state.off);
  // Another ship may have something that can be built.
  const buildable = (index) => PARTS.some((_, p) => !blocked(state, index, p));
  const ready = (from, to) => state.ships.slice(from, to).some((s) => buildable(s.index) || canRefit(state, s.index));
  const missing = ["alloy", "crystal"].find((name) => cost[name] > state.has[name]);
  const move = (by) => () => {
    haptic();
    const to = (at + by + SHIPS.length) % SHIPS.length;
    setAt(to);
    setStep(firstStep(state, to));
    setPreview(false);
    setSpark("");
  };
  return (
    <div className={"sp-yard" + (painting ? " sp-painting" : "")}>
      <button type="button" className="sp-has" aria-label="Stores" onClick={onStores}>
        {["fuel", "alloy", "crystal"].map((name) => (
          <Amount key={name} name={name} value={state.has[name]} />
        ))}
        <ChevronRight size={18} />
      </button>
      <div className="sp-stage" ref={stage}>
        {(state.next || state.beyond?.next) && <Art name={ahead(state)} size={2} className="sp-ahead" />}
        {!!size && (
          <div className={"sp-hull" + (ship.open ? "" : " sp-dark") + (plan ? " sp-plan" : "")}>
            <ShipArt
              ship={ship.id}
              built={ship.built}
              levels={ship.levels}
              ghost={preview && !level ? ship.built | (1 << part) : null}
              ghostUp={preview && level && why !== "best" ? part : null}
              look={shown}
              form={shape}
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
        {!painting && ship.ready && state.ships.filter(({ ready }) => ready).length > 1 && (
          <button type="button" className="sp-to-paint sp-to-fly" aria-pressed={ship.flying} onClick={() => space.takeOff(at) && haptic("confirm")}>
            <Rocket size={18} />
            {ship.flying ? "Flying" : "Fly"}
          </button>
        )}
        <div className="sp-switch">
          <button type="button" aria-label="Previous ship" onClick={move(-1)}>
            <ChevronLeft size={22} />
            {ready(0, at) && <i className="sp-ready" />}
          </button>
          <div>
            <h2>{shape ? nameOf(at, shape) : ship.name}</h2>
            {ship.ready && <p>{ship.job}</p>}
          </div>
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
            const done = space.buyPaint(id);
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
          {refittable(at) && (
            <div className="sp-kinds sp-sides">
              {["Parts", "Paths"].map((name, i) => (
                <button key={name} type="button" aria-pressed={paths === !!i} onClick={() => (haptic(), setOnPaths(!!i), setPreview(false))}>
                  {name}
                  {(i ? canRefit(state, at) : buildable(at)) && <i className="sp-ready" />}
                </button>
              ))}
            </div>
          )}
          {paths && (
            <>
              <Paths ship={ship} look={look} at={step} onChoose={setStep} />
              <Step
                {...{ state, ship }}
                at={step}
                onShow={() => space.reshape(at, step.path, step.step)}
                onRefit={() => {
                  if (!space.refit(at, step.path, step.step)) return;
                  haptic("confirm");
                  setSpark(plan ? "levelup" : "build");
                }}
              />
            </>
          )}
          {!paths && (
            <>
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
                {why === "built" && <p className="sp-lock">Upgrades start when every part is built</p>}
                {why === "best" && <p className="sp-lock">{LEVELS.at(-1).name} is the highest level</p>}
                {why === "locked" && <p className="sp-lock">After the {SHIPS[at - 1].name}</p>}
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
                          if (!space.build(at, part)) return;
                          haptic("confirm");
                          setPreview(false);
                          const last = level ? level === LEVELS.length - 1 : ship.count === PARTS.length - 1;
                          setSpark(last ? "levelup" : "build");
                        }}
                      >
                        {why ? needs(cost[missing] - state.has[missing], missing) : level ? "Upgrade" : "Build"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Stores({ state, week, book, logs, onGuide }) {
  // The part that needs the least more. Without one, the upgrade that does.
  const all = state.ships
    .filter((ship) => ship.open)
    .flatMap((ship) => PARTS.map((_, p) => ({ ship, p, level: ship.levels[p] })))
    .filter(({ ship, p }) => ["", "short"].includes(blocked(state, ship.index, p)));
  const parts = all.filter((g) => !g.level);
  const goal = (parts.length ? parts : all)
    .map((g) => ({ ...g, cost: price(g.ship.index, g.p, g.level + 1, state.off) }))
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
  return (
    <div className="sp-page">
      {store(
        "fuel",
        "Fuel",
        state.pays.fuel + " an hour",
        state.next && state.progress,
        state.next ? `${Math.floor(state.progress * 100)}% to ${the(state.next)}` : "for colonies",
      )}
      {store("alloy", "Alloy", state.pays.alloy + " an hour", goal ? state.has.alloy / goal.cost.alloy : 1, goal && "of " + count(goal.cost.alloy))}
      {store("crystal", "Crystal", state.pays.crystal + " an hour", goal ? state.has.crystal / goal.cost.crystal : 1, goal && "of " + count(goal.cost.crystal))}
      {goal && <p className="sp-note">Next {goal.level ? "upgrade" : "part"}: {goal.ship.parts[goal.p]}</p>}
      <Week week={week} />
      {last && (
        <section className="sp-card">
          <div className="sp-line">
            <h2>Last workout</h2>
            <span>{title(last)}</span>
          </div>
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

/** The workouts of this week, and what is left to do for its bonus. */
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
      <p>{week.full ? "Bonus earned" : week.byPlan ? "Finish the whole plan for a bonus" : "Finish 3 workouts for a bonus"}</p>
    </section>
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
              <Blocks part={now.done / now.goal} of={now.goal} tone="week" label={`${now.done} of ${now.goal} workouts`} />
              <span className="sp-num">
                {now.done} of {now.goal}
              </span>
            </div>
          )}
          <p className={now.earned ? "sp-got" : ""}>
            {now.earned
              ? "Patch earned"
              : now.on
                ? `Workouts until ${day(now.to, -1)}`
                : `${now.goal} workouts from ${day(now.from)}`}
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
      <ul className="sp-crew">
        {people.map(({ id, name, job, type, first, steps, next, left, part }, i) => {
          const latest = steps.at(-1);
          if (!latest)
            return (
              <li key={id} className="sp-member">
                <Face index={i} rank={0} />
                <div>
                  <h2>{job}</h2>
                  <p>First {first}</p>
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
                  <small>{next ? `${left} ${left === 1 ? "workout" : "workouts"} to ${next}` : "Highest rank"}</small>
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
  const power = useMemo(() => works({ ...book, ...added }), [book, added]);
  // What didn't fit into the store became cargo at once.
  const before = useMemo(() => {
    const { ["ride-" + log.id]: _, ...before } = { ...book, ...added };
    return before;
  }, [book, added]);
  const overtime = useMemo(() => (works({ ...book, ...added }, ride.at)?.all ?? 0) - (works(before, ride.at)?.all ?? 0), [before]);
  const brought = useMemo(() => salvage({ ...book, ...added }), [before]);
  const sites = useMemo(() => projects({ ...book, ...added }), [before]);
  // What the ship did on this ride, apart from flying.
  const flyer = useMemo(() => shipState({ ...book, ...added }).ships[ride.ship ?? 0], [before]);
  const work = did(ride, { building: sites?.next || Object.keys(added).some((id) => id.startsWith("built-")), colonies: power?.colonies.length });
  const row = (name, title) => (
    <div className="sp-pay">
      <span className="sp-picked">
        <Art name={name} size={2} />
        {ride[name] > 0 && <Art name="pickup" size={2} />}
      </span>
      <h2>{title}</h2>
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
    <div className="space sp-banked" role="dialog" aria-modal="true" aria-label="Ride saved">
      <div className="sp-banked-body">
        <div className="sp-banked-top">
          <div className="sp-line">
            <h1>Ride saved</h1>
            <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
              <X size={22} />
            </button>
          </div>
          <p>
            {title(log)} · {Math.round(ride.sec / 60)} min
          </p>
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
          {sites && ride.sec > 0 && <Built projects={sites} added={added} />}
          {row("fuel", "Fuel")}
          {row("alloy", "Alloy")}
          {row("crystal", "Crystal")}
          {!!work.length && (
            <div className="sp-extra">
              {flyer.form ? <Small ship={flyer.id} form={flyer.form} levels={flyer.levels} look={null} /> : <Art name={flyer.id} />}
              <h2>{flyer.name}</h2>
              <span>{work.join(" · ")}</span>
            </div>
          )}
          {bonus && extra(<Art name="cheering" />, bonus.easy ? "Easy week done" : "Full week", bonus)}
          {crate && extra(<Art name="crate" />, "Supply crate", crate)}
          {arrived.map((stop) => extra(<Art name={stop.id} size={0.4} />, "Reached " + the(stop), stop))}
          {power?.on && ride.sec > 0 && extra(<Art name="power" />, "Outposts run until " + untilWhen(power.until), {})}
          {brought.waiting > salvage(before).waiting &&
            extra(<Salvage index={SALVAGE.indexOf(brought.find)} size={0.5} />, "Crew find: " + brought.find.name, {})}
          {overtime >= 1 && (
            <div className="sp-extra">
              <Art name="crate" />
              <h2>Overtime</h2>
              <span className="sp-num">+{short(overtime)}</span>
            </div>
          )}
          {beyond?.next && ride.sec > 0 && (
            <div className="sp-extra sp-scanned">
              <h2>To {beyond.next.name}</h2>
              <Blocks part={beyond.next.part} of={12} label={`${Math.floor(beyond.next.part * 100)}%`} />
            </div>
          )}
          {!!beyond?.choice.length && (
            <div className="sp-extra">
              <h2>Choose the next star on Trip</h2>
            </div>
          )}
          {expedition.on && !expedition.earned && ride.done && (
            <div className="sp-extra sp-scanned">
              <h2>{expedition.name}</h2>
              <Blocks part={expedition.done / expedition.goal} of={expedition.goal} tone="week" label={`${expedition.done} of ${expedition.goal} workouts`} />
            </div>
          )}
          {!scan.news.length && !scan.all && ride.sec > 0 && (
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
