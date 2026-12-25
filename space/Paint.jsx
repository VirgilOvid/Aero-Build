// The paint shop on the Ship page. The ship itself shows what is chosen. paint.mjs has the
// paints and what they ask for.
import React, { useMemo, useState } from "react";
import { Check, Lock, X } from "lucide-react";
import { useBack } from "../back.mjs";
import { haptic } from "../platform.mjs";
import { useSaved } from "../saved.mjs";
import { Blocks, count, Sample } from "./Art.jsx";
import { KINDS, paints, readLook, writeLook } from "./paint.mjs";
import { Amount } from "./Ship.jsx";

/** The paint of the rider's ship, and a function that changes it. */
export function useLook() {
  const [profile, setProfile] = useSaved("profile");
  const look = useMemo(() => readLook(profile.look), [profile.look]);
  return [look, (look) => setProfile((prev) => ({ ...prev, look: writeLook(look) }))];
}

/** `tried` is a paint that the rider doesn't have yet, and `onTry` puts it on the ship. */
export default function Paint({ book, logs, has, look, tried, onLook, onTry, onBuy, onClose }) {
  const [kind, setKind] = useState("color");
  const all = useMemo(() => paints(book, logs), [book, logs]);
  useBack(true, onClose);
  const shown = all.find(({ id }) => id === (tried?.kind === kind ? tried : look[kind]).id);
  const { price, goal } = shown;
  const missing = price && ["alloy", "crystal"].find((name) => price[name] > has[name]);
  function choose(paint) {
    haptic();
    onTry(paint.has ? null : paint);
    if (paint.has) onLook({ ...look, [paint.kind]: paint });
  }
  return (
    <div className="sp-build sp-paint" data-pad-content>
      <div className="sp-kinds">
        {KINDS.map(({ id, name }) => (
          <button key={id} type="button" aria-pressed={kind === id} onClick={() => (haptic(), setKind(id), onTry(null))}>
            {name}
          </button>
        ))}
        <button type="button" aria-label="Close the paint shop" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <div className="sp-paints">
        {all
          .filter((paint) => paint.kind === kind)
          .map((paint) => (
            <button
              key={paint.id}
              type="button"
              aria-pressed={paint === shown}
              aria-label={paint.name + (paint.has ? "" : paint.price ? ", for sale" : ", locked")}
              className={paint.has ? "" : "sp-away"}
              onClick={() => choose(paint)}
            >
              <Sample kind={kind} look={{ ...look, ...(kind === "color" && { pattern: PLAIN }), [kind]: paint }} />
              {paint.id === look[kind].id ? <Check size={14} /> : !paint.has && paint.goal && <Lock size={14} />}
            </button>
          ))}
      </div>
      <div className="sp-part">
        <div className="sp-line">
          <h2>{shown.name}</h2>
          {shown.has ? (
            <span>In use</span>
          ) : (
            goal && (
              <span>
                {count(goal.so)} of {count(goal.of)}
              </span>
            )
          )}
        </div>
        {!shown.has && goal && (
          <>
            <p>{goal.how}</p>
            <Blocks part={goal.so / goal.of} label={`${Math.floor((goal.so / goal.of) * 100)}%`} />
          </>
        )}
        {!shown.has && price && (
          <>
            <div className="sp-cost">
              {["alloy", "crystal"].map((name) => (
                <Amount key={name} name={name} value={price[name]} short={price[name] > has[name]} />
              ))}
            </div>
            <div className="sp-acts">
              <button
                type="button"
                className="sp-main"
                disabled={!!missing}
                onClick={() => {
                  if (!onBuy(shown.id)) return;
                  haptic("confirm");
                  onLook({ ...look, [kind]: shown });
                  onTry(null);
                }}
              >
                {missing ? `Need ${count(price[missing] - has[missing])} more ${missing}` : "Buy"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
const PLAIN = readLook("").pattern;
