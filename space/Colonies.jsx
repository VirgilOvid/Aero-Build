// The Colonies page: the newest one large, with its buildings, and below it all the stars that
// the rider has reached. Each one makes its own cargo (works.mjs).
import React, { useRef, useState } from "react";
import { haptic } from "../platform.mjs";
import { Art } from "./Art.jsx";
import { SIZES } from "./outposts.mjs";
import { shortDate } from "./Ship.jsx";
import { Cargo, exact, freshColony, Place, Power, useCargo } from "./Works.jsx";
import { short } from "./works.mjs";

export default function Colonies({ works, now, people, has, onBuild, ...actions }) {
  const { colonies } = works;
  const isFresh = (colony) => freshColony(works, colony, people, has);
  const [at, setAt] = useState(() => (isFresh(colonies.at(-1)) ? colonies.at(-1) : (colonies.findLast(isFresh) ?? colonies.at(-1))).id);
  const colony = colonies.find(({ id }) => id === at) ?? colonies.at(-1);
  const cargo = useCargo(works, now, colony);
  const card = useRef(null);
  return (
    <>
      <div className="sp-has sp-cargo" ref={card}>
        <Cargo value={exact(cargo)} />
        <Power works={works} now={now} />
      </div>
      <Place key={at} {...{ works, cargo, now, people, has, onBuild }} spot={colony} {...actions} />
      {colonies.length > 1 && (
        <ul className="sp-page sp-reached" aria-label="Colonies">
          {colonies.toReversed().map((star) => (
            <li key={star.id}>
              <button
                type="button"
                aria-pressed={star === colony}
                onClick={() => {
                  haptic();
                  setAt(star.id);
                  // The list is below the picture.
                  window.scrollTo(0, 0);
                }}
              >
                <Art name={star.id === "centauri" ? star.id : "star-" + star.id} size={star.id === "centauri" ? 0.48 : 0.75} />
                <span>
                  <span className="sp-line">
                    <b>{star.name}</b>
                    <span className="sp-num">{short(star.rate)}/h</span>
                  </span>
                  <small>
                    {SIZES[star.size].name} · {shortDate(star.at)}
                  </small>
                </span>
                {isFresh(star) && <i className="sp-ready" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
