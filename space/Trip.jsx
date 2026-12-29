// The Trip page: the map (galaxy.mjs), and a card for the place that is picked on it. The next
// star is chosen here too.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { android, haptic } from "../platform.mjs";
import { Art, Blocks, count, World } from "./Art.jsx";
import art from "./art/map.json";
import picture from "./art/map.png?no-inline";
import { clearest, Galaxy, LEVELS } from "./galaxy.mjs";
import { PLACES as COLONIES, WORLDS } from "./outposts.mjs";
import { SHIPS, STOPS } from "./rules.mjs";
import { Amount, shortDate } from "./Ship.jsx";
import { STARS } from "./stars.mjs";
import { groundOf } from "./works.mjs";

const PLACES = new Map([...STOPS, ...STARS].map((place) => [place.id, place]));
const upright = () => android && window.innerHeight > window.innerWidth;
/** How far up the camera is on each level. Upright, the way needs more of the height. */
const pitch = (z) => (upright() ? [0.72, 0.95, 0.95] : [0.62, 0.62, 1])[z];
/** What the map leaves free. On a computer the card is over it. */
const pad = () => (!android ? [30, 380, 10, 0] : upright() ? [44, 0, 8, 0] : [16, 0, 8, 0]);
const plural = (n, one) => `${count(n)} ${one}${n === 1 ? "" : "s"}`;
/** Aero's first look at the map starts far away. */
let seen = false;

export default function Trip({ state, book, planned, onDepart }) {
  const { days, progress, beyond } = state;
  const choice = beyond?.choice ?? [];
  // Since Alpha Centauri, the first trip is over, whatever the way there was.
  const last = beyond ? STOPS.at(-1) : state.last;
  const next = beyond ? beyond.next : state.next;
  // The one that takes about as long as the plan.
  const off = (star) => Math.abs(star.weeks - planned);
  const fits = planned >= 6 && choice.length ? choice.reduce((best, star) => (off(star) < off(best) ? star : best)) : null;
  const usual = (next ?? fits ?? choice[0] ?? beyond?.reached.at(-1) ?? last).id;

  const [tapped, setTapped] = useState(null);
  const picked = tapped ?? usual;
  const [level, setLevel] = useState(beyond ? 1 : 0);
  const trip = useMemo(
    () => ({
      reached: [...STOPS.slice(0, STOPS.indexOf(last) + 1), ...(beyond?.reached ?? [])].map(({ id }) => id),
      next: next?.id ?? null,
      part: beyond?.next ? beyond.next.part : state.far ? progress : 0,
      weeks: next?.weeks,
      choice,
      ship: SHIPS[state.ships.findLastIndex((ship) => ship.open)].id,
    }),
    [state],
  );

  // Between the stars, the camera turns so that those to choose from are apart.
  const near = beyond ? [(beyond.reached.at(-1) ?? last).id, ...(beyond.next ? [beyond.next] : choice).map(({ id }) => id)].join() : "";
  const yaw = useMemo(() => (near.includes(",") ? clearest(near.split(","), pitch(1)) : 2.4), [near]);
  const view = (z) => ({ z, pitch: pitch(z), yaw: z === 1 ? yaw : 2.4 });

  const root = useRef(null);
  const map = useRef(null);
  const here = useRef(null);
  here.current = view(level);
  useEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let later;
    const start = () => {
      clearTimeout(later);
      map.current?.end();
      const far = !calm.matches && !seen;
      seen = true;
      const image = Object.assign(new Image(), { src: picture });
      map.current = new Galaxy(root.current, { image, art, view: far ? view(2) : here.current, pad, still: calm.matches, onLevel: setLevel });
      if (far) later = setTimeout(() => map.current.fly(view(beyond ? 1 : 0), 2600), 500);
    };
    start();
    calm.addEventListener("change", start);
    return () => {
      clearTimeout(later);
      calm.removeEventListener("change", start);
      map.current.end();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    const show = () => map.current?.show(trip, picked);
    show();
    // The names are wider or narrower with their own font.
    document.fonts.ready.then(show);
  }, [trip, picked]);
  // After a departure or an arrival, other stars matter.
  const before = useRef(near);
  useEffect(() => {
    if (before.current !== near && level === 1) map.current.fly(here.current);
    before.current = near;
  }, [near]);
  function go(to) {
    haptic();
    setLevel(to);
    map.current.fly(view(to));
  }

  const weeksTo = (id) => choice.find((star) => star.id === id)?.weeks;
  const known = (id) => trip.reached.includes(id) || id === trip.next || !!weeksTo(id);
  const heading = choice.length ? "Choose the next star" : !next && beyond ? "Every star reached" : "";
  return (
    <section className="sp-trip" aria-label="Map">
      <div className="sp-map" ref={root} data-pad-grid>
        <canvas aria-hidden="true" />
        <button type="button" data-id="home" aria-label="Home" onClick={() => go(1)}>
          <span>Home</span>
        </button>
        {[...PLACES.values()].map(({ id, name, fact }) => (
          <button
            key={id}
            type="button"
            data-id={id}
            // Too many names would hide the stars.
            data-quiet={!!fact && !known(id)}
            aria-label={name}
            aria-pressed={id === picked}
            onClick={() => {
              haptic();
              setTapped(id);
            }}
          >
            <span>
              {name}
              {weeksTo(id) && <small>{weeksTo(id)} weeks</small>}
            </span>
          </button>
        ))}
      </div>
      {heading && (
        <div className="sp-over">
          <h2>{heading}</h2>
          {beyond.ahead >= 0.1 && <p>{beyond.ahead.toFixed(1)} weeks flown</p>}
        </div>
      )}
      <div className="sp-levels" role="group" aria-label="Zoom">
        {LEVELS.map((name, i) => (
          <button key={name} type="button" aria-pressed={i === level} onClick={() => go(i)}>
            {name}
          </button>
        ))}
      </div>
      <Place place={PLACES.get(picked)} {...{ trip, book, days, fits }} flown={beyond?.next?.id === picked ? beyond.next : null}>
        {weeksTo(picked) && (
          <button
            type="button"
            className="sp-main"
            onClick={() => {
              if (!onDepart(picked)) return;
              haptic("confirm");
              setTapped(null);
            }}
          >
            Fly to {PLACES.get(picked).name}
          </button>
        )}
      </Place>
    </section>
  );
}

/** `flown` is the voyage there, while the ship is on its way. */
function Place({ place, trip, book, days, fits, flown, children }) {
  const { id, name, fact, lightYears, weeks } = place;
  const done = trip.reached.includes(id);
  const kind = COLONIES.find((one) => one.id === id)?.world;
  const at = book["stop-" + id]?.at;
  const when =
    id === "earth"
      ? "Launch"
      : done
        ? "Reached" + (at ? " " + shortDate(at) : "")
        : flown
          ? plural(flown.left, "week") + " left"
          : fact
            ? plural(weeks, "week")
            : id !== trip.next
              ? "Ahead"
              : days == null
                ? "Next"
                : plural(days, "day") + " left";
  return (
    <section className={"sp-card sp-place" + (fact ? " sp-far" : "")} aria-live="polite">
      <div className="sp-place-top">
        <span>
          <Art name={fact ? "star-" + id : id} size={fact ? 1 : 0.8} />
        </span>
        <div>
          <h2>{name}</h2>
          <p className="sp-num">{when}</p>
          {fits?.id === id && <em>Fits the plan</em>}
        </div>
      </div>
      {flown && <Blocks part={flown.part} of={flown.weeks} label={`${Math.floor(flown.part * 100)}%`} />}
      {fact && (
        <p>
          {fact} {lightYears} light-years from home.
        </p>
      )}
      {kind > 0 && (
        <div className="sp-land">
          <World index={kind} />
          <p>
            <b>{WORLDS[kind].name}</b> {WORLDS[kind].note}
          </p>
        </div>
      )}
      {!done && place.alloy > 0 && (
        <div className="sp-has">
          <span>Reward</span>
          <Amount name="alloy" value={place.alloy} label="alloy on arrival" />
          <Amount name="crystal" value={place.crystal} label="crystal on arrival" />
          {groundOf(weeks) > 1 && <span>Colony ×{groundOf(weeks)}</span>}
        </div>
      )}
      {children}
    </section>
  );
}
