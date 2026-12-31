// The Projects page: one of them large, where it stands, with what it does and costs, and below it
// all that the rider can build (projects.mjs). While one is being built, it grows with every ride.
import React, { useEffect, useRef, useState } from "react";
import { haptic } from "../platform.mjs";
import { Blocks, Project, ProjectArt, WORK_SIZE } from "./Art.jsx";
import { PLACES } from "./outposts.mjs";
import { BEST, COMPLETE, does, payable } from "./projects.mjs";
import { Amount, useScale } from "./Ship.jsx";
import { short, WORKS } from "./works.mjs";
import { Cargo, useCargo } from "./Works.jsx";

export const weeks = (n) => n + (n === 1 ? " week" : " weeks");
const placeOf = ({ id }) => [...WORKS, ...PLACES].find((place) => place.id === id).name;
/** Something new to build: nothing else is, and there's enough for it. */
export const canBegin = (projects, has) => !!projects && !projects.next && projects.list.some((one) => payable(one.cost, has));

/** What some levels depend on, and how much that is now. */
const COUNTS = {
  telescope: (works) => [works.finds, "find"],
  shipyard: (works) => [works.ship, "ship level"],
  market: (works) => [works.cities, "city", "cities"],
};

export default function Projects({ projects, works, now, has, onBegin, onBurn }) {
  const cargo = useCargo(works, now);
  const { list, next } = projects;
  const stock = { ...has, cargo };
  const [at, setAt] = useState(() => (list.find((one) => one.running) ?? list.find((one) => payable(one.cost, stock)) ?? list.at(-1)).id);
  const one = list.find(({ id }) => id === at);
  return (
    <>
      <div className="sp-has sp-stock">
        <Cargo value={short(cargo)} />
        {["crystal", "alloy", "fuel"].map((name) => (name !== "fuel" || works.colonies.length > 0) && <Amount key={name} name={name} value={has[name]} />)}
      </div>
      <Site key={at} {...{ one, works, next, stock, onBegin, onBurn }} />
      {list.length > 1 && (
        <ul className="sp-page sp-reached sp-sites" aria-label="Projects">
          {list.map((other) => (
            <li key={other.id}>
              <button
                type="button"
                aria-pressed={other === one}
                onClick={() => {
                  haptic();
                  setAt(other.id);
                  // The list is below the picture.
                  window.scrollTo(0, 0);
                }}
              >
                <Project index={other.index} level={other.level} part={other.running?.part} size={0.5} />
                <span>
                  <span className="sp-line">
                    <b>{other.name}</b>
                    <span className="sp-num">{other.running ? Math.floor(100 * other.running.part) + "%" : !!other.level && "Level " + other.level}</span>
                  </span>
                  <small>{does(other.index, other.level || 1)}</small>
                </span>
                {!next && !other.level && payable(other.cost, stock) && <i className="sp-ready" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Site({ one, works, next, stock, onBegin, onBurn }) {
  const { id, name, index, level, site, running, cost } = one;
  const view = useRef(null);
  const size = useScale(view, 0, WORK_SIZE);
  const [spark, setSpark] = useState(0);
  useEffect(() => {
    if (!spark) return;
    const timer = setTimeout(() => setSpark(0), 1400);
    return () => clearTimeout(timer);
  }, [spark]);
  const [n, single, plural = single + "s"] = COUNTS[id]?.(works) ?? [];
  const act = (does) => () => {
    if (!does()) return;
    haptic("confirm");
    setSpark(Date.now());
  };
  return (
    <section className="sp-work sp-site" aria-label={name}>
      <div className="sp-view" ref={view}>
        {!!size && <ProjectArt project={one} size={size} spark={spark || null} />}
      </div>
      <div className="sp-about">
        <div className="sp-line sp-work-name">
          <h2>{name}</h2>
          <span>{placeOf(site)}</span>
        </div>
        <div className="sp-grows">
          <b>{level ? "Level " + level : "New"}</b>
          <Blocks part={level / (level < COMPLETE ? COMPLETE : BEST)} of={level < COMPLETE ? COMPLETE : BEST} tone="week" label={`Level ${level}`} />
        </div>
        <p className="sp-does">
          {does(index, level || 1, level > 0 && level < BEST && level + 1)}
          {n > 0 && <span>{`${n} ${n === 1 ? single : plural} now`}</span>}
        </p>
      </div>
      {level < BEST && (
        <div className="sp-begin">
          {running ? (
            <div>
              <Blocks part={running.part} of={20} label={`${Math.floor(100 * running.part)}% of level ${level + 1}`} />
              <p>{weeks(running.left)} of training left</p>
            </div>
          ) : (
            <div>
              <div className="sp-price">
                {Object.entries(cost).map(([name, n]) =>
                  name === "cargo" ? <Cargo key={name} value={short(n)} low={n > stock.cargo} /> : <Amount key={name} name={name} value={n} short={n > stock[name]} />,
                )}
              </div>
              <p>{weeks(one.weeks)} of training</p>
            </div>
          )}
          {!running && (
            <button type="button" className="sp-buy" disabled={!!next || !payable(cost, stock)} onClick={act(() => onBegin(id))}>
              {next ? "After " + next.name : level ? "Level " + (level + 1) : "Build"}
            </button>
          )}
          {running?.fuel && (
            <button type="button" className="sp-buy" disabled={running.fuel > stock.fuel} onClick={act(onBurn)}>
              1 week less
              <Amount name="fuel" value={running.fuel} short={running.fuel > stock.fuel} />
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** After a ride: a level that is done, or how far the current one is. */
export function Built({ projects, added }) {
  const done = Object.keys(added)
    .filter((id) => id.startsWith("built-"))
    .map((id) => id.split("-"));
  const { next, list } = projects;
  return (
    <>
      {done.map(([, id, level]) => {
        const one = list.find((one) => one.id === id);
        return (
          <div className="sp-extra sp-found" key={id}>
            <Project index={one.index} level={+level} size={0.5} />
            <div>
              <h2>{`${one.name}: level ${level}`}</h2>
              <p>{does(one.index, +level)}</p>
            </div>
          </div>
        );
      })}
      {next && (
        <div className="sp-extra sp-scanned">
          <h2>{next.name}</h2>
          <Blocks part={next.part} of={12} label={`${Math.floor(100 * next.part)}%`} />
        </div>
      )}
      {!next && done.length > 0 && (
        <div className="sp-extra">
          <h2>Choose the next project</h2>
        </div>
      )}
    </>
  );
}
