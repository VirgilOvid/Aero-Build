// The paths of a ship on the Ship page: six steps to choose from, and what each one brings.
// refits.mjs has them, and rules.mjs what they cost.
import React from "react";
import { haptic } from "../platform.mjs";
import { Small } from "./Art.jsx";
import { does, FLEET, MARKS, STEPS, TOP } from "./refits.mjs";
import { refitting } from "./rules.mjs";
import { Amount, needs } from "./Ship.jsx";

const ALL = [0, 1].flatMap((path) => Array.from({ length: STEPS }, (_, i) => ({ path, step: i + 1 })));
/** Whether the rider can do something on the paths of a ship: a refit, or another level. */
export const canRefit = (state, ship) => ALL.some(({ path, step }) => !refitting(state, ship, path, step).why);
/** The step to show first: a refit that's possible, a level that is, or the next refit. */
export function firstStep(state, ship) {
  const all = ALL.map((one) => ({ ...one, ...refitting(state, ship, one.path, one.step) }));
  const { path, step } = all.find((one) => !one.why && !one.level) ?? all.find((one) => !one.why) ?? all.find((one) => ["short", "weeks"].includes(one.why) && !one.level) ?? all[0];
  return { path, step };
}

export function Paths({ ship, look, at, onChoose }) {
  return (
    <div className="sp-paths">
      {ship.paths.map(({ id, name, path, step: reached, gear }) => (
        <div key={id} role="group" aria-label={name}>
          <h3>{name}</h3>
          {gear.map(({ level }, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={at.path === path && at.step === i + 1}
              aria-label={`${name} Mk ${MARKS[i]}` + (level ? `, level ${level}` : "")}
              className={level ? "sp-built" : i > reached ? "sp-later" : ""}
              onClick={() => {
                haptic();
                onChoose({ path, step: i + 1 });
              }}
            >
              <Small ship={ship.id} form={{ path, step: i + 1 }} levels={ship.levels} look={look} />
              Mk {MARKS[i]}
              <span className="sp-level" aria-hidden="true">
                {Array.from({ length: TOP }, (_, l) => (
                  <i key={l} className={l < level ? "sp-full" : ""} />
                ))}
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

export function Step({ state, ship, at: { path, step }, onRefit, onShow }) {
  const { why, level, cost } = refitting(state, ship.index, path, step);
  const { id, name, always } = FLEET[ship.index].paths[path].gear[step - 1];
  const other = level > 0 && !(ship.form.path === path && ship.form.step === step);
  const left = Math.ceil(ship.needs - ship.weeks - 1e-6);
  const missing = ["alloy", "crystal"].find((name) => cost?.[name] > state.has[name]);
  return (
    <div className="sp-part">
      <div className="sp-line">
        <h2>{name}</h2>
        <span>{level ? `Level ${level} of ${TOP}` : why === "before" ? "" : `${Math.min(ship.needs, Math.floor(ship.weeks + 1e-6))} of ${ship.needs} weeks flown`}</span>
      </div>
      <p>{does(id, level || 1, level && level < TOP ? level + 1 : 0)}</p>
      {cost ? (
        <div className="sp-cost">
          {["alloy", "crystal"].map((name) => (
            <Amount key={name} name={name} value={cost[name]} short={cost[name] > state.has[name]} />
          ))}
          {always && <span className="sp-look">On every ship</span>}
        </div>
      ) : (
        <p className="sp-lock">{why === "best" ? "Highest level" : `After Mk ${MARKS[step - 2]}`}</p>
      )}
      {(cost || other) && (
        <div className="sp-acts">
          {other && (
            <button type="button" className="sp-line-button" onClick={() => (haptic(), onShow())}>
              Use shape
            </button>
          )}
          {cost && (
            <button type="button" className="sp-main" disabled={!!why} onClick={onRefit}>
              {why === "weeks" ? `Fly ${left} more ${left === 1 ? "week" : "weeks"}` : why ? needs(cost[missing] - state.has[missing], missing) : level ? "Upgrade" : "Refit"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
