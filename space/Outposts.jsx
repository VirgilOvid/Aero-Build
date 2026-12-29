// The outposts at the stars, on the Outposts page: one of them large, with its buildings, and below it all
// the stars that the rider has reached, the latest one first.
import React, { useEffect, useRef, useState } from "react";
import { haptic } from "../platform.mjs";
import { Art, count, OutpostArt } from "./Art.jsx";
import { BUILDINGS, cost, SUPPLY } from "./outposts.mjs";
import { affordable, RESOURCES } from "./rules.mjs";
import { Amount, shortDate } from "./Ship.jsx";
import { STAR } from "./works.mjs";

const finished = (base) => base.count === BUILDINGS.length;

export default function Outposts({ bases, has, onBuild }) {
  const can = (base, i) => !base.built[i] && affordable(has, i, base.number);
  // The first one that isn't finished, because it costs the least.
  const [place, setPlace] = useState(() => (bases.find((base) => !finished(base)) ?? bases.at(-1)).id);
  const base = bases.find(({ id }) => id === place) ?? bases[0];
  const firstOf = (base) => {
    const open = BUILDINGS.findIndex((_, i) => can(base, i));
    return open >= 0 ? open : Math.max(0, base.built.indexOf(false));
  };
  const [picked, setPicked] = useState(() => firstOf(base));
  const [spark, setSpark] = useState(null);
  useEffect(() => {
    if (spark == null) return;
    const timer = setTimeout(() => setSpark(null), 500);
    return () => clearTimeout(timer);
  }, [spark]);
  const card = useRef(null);

  const building = BUILDINGS[picked];
  const there = base.built[picked];
  const price = cost(picked, base.number);
  // Crystal takes the longest to earn, so it's named first.
  const missing = [...RESOURCES].reverse().find((name) => price[name] > has[name]);
  function show(next) {
    haptic();
    setPlace(next.id);
    setPicked(firstOf(next));
    setSpark(null);
    // The list is below the card, and the header can hide the top of it.
    if (card.current.getBoundingClientRect().top < 100) card.current.scrollIntoView();
  }
  return (
    <>
      <section className="sp-base" ref={card} aria-label={"Outpost at " + base.name}>
        <OutpostArt base={base} ghost={there ? null : picked} spark={spark} />
        <div className="sp-line">
          <h2>{base.name}</h2>
          <span>{finished(base) ? "Finished" : `${base.count} of ${BUILDINGS.length} built`}</span>
        </div>
        <div className="sp-parts">
          {BUILDINGS.map(({ id, name, short }, i) => (
            <button
              key={id}
              type="button"
              aria-pressed={i === picked}
              aria-label={name + (base.built[i] ? ", built" : "")}
              className={base.built[i] ? "sp-built" : ""}
              onClick={() => {
                haptic();
                setPicked(i);
              }}
            >
              {short}
            </button>
          ))}
        </div>
        <div className={"sp-part" + (finished(base) ? " sp-finished" : "")}>
          <h2>{building.name}</h2>
          <p>{building.note}</p>
          {!there && (
            <>
              <div className="sp-cost">
                {RESOURCES.map((name) => (
                  <Amount key={name} name={name} value={price[name]} short={price[name] > has[name]} />
                ))}
                <span className="sp-look">Outposts +{STAR}%</span>
              </div>
              <div className="sp-acts">
                <button
                  type="button"
                  className="sp-main"
                  disabled={!!missing}
                  onClick={() => {
                    if (!onBuild(base.id, picked)) return;
                    haptic("confirm");
                    setSpark(picked);
                  }}
                >
                  {missing ? `Need ${count(price[missing] - has[missing])} more ${missing}` : "Build"}
                </button>
              </div>
            </>
          )}
          <p className="sp-supply">
            {finished(base) ? `Sends ${SUPPLY} crystal for every week with a ride.` : `Once finished, it sends ${SUPPLY} crystal a week.`}
          </p>
        </div>
      </section>
      {bases.length > 1 && (
        <ul className="sp-reached" aria-label="Outposts">
          {bases.toReversed().map((star) => (
            <li key={star.id}>
              <button type="button" aria-pressed={star === base} onClick={() => show(star)}>
                <Art name={star.id === "centauri" ? star.id : "star-" + star.id} size={star.id === "centauri" ? 0.64 : 1} />
                <span>
                  <span className="sp-line">
                    <b>{star.name}</b>
                    <span>
                      {star.count} of {BUILDINGS.length}
                    </span>
                  </span>
                  <span className="sp-fact">{star.fact}</span>
                  <small>
                    {shortDate(star.at)} · {star.lightYears} light-years from home
                  </small>
                </span>
                {BUILDINGS.some((_, i) => can(star, i)) && <i className="sp-ready" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
