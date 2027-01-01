// What the rider did in a month, a week or a day, by its kind. On both calendars.
import React, { useMemo } from "react";
import { Activity, Bike, Dumbbell, Footprints, Snowflake, Waves } from "lucide-react";
import { timeSpan } from "./PlanFields.jsx";
import { deeds, distance, KINDS, totals } from "./totals.mjs";

/** Lucide has nobody who runs. */
const Runner = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="15.5" cy="4" r="1.8" />
    <path d="M7 10l3.2-2.6 4 1.4-2.6 5.4 3.6 2.6-.7 4.7M14.2 8.8l2 2.7h3.3M10.6 14.8L8.8 18H4.5" />
  </svg>
);
const ICONS = { indoor: Bike, outdoor: Bike, run: Runner, swim: Waves, walk: Footprints, strength: Dumbbell, ski: Snowflake };

export function SportIcon({ sport, size }) {
  const Icon = ICONS[sport];
  return <Icon size={size} />;
}

/** ["1 h 05", "22.4 mi"], or what is known of it */
export const amounts = ({ kind, seconds, meters }, imperial) =>
  [seconds > 0 && timeSpan(seconds), distance(meters, imperial, kind)?.join(" ")].filter(Boolean);

/** The time and the distance of what was done on a day. `most` is how many lines there are. */
export function Done({ list, imperial, most = 2 }) {
  const shown = list.length > most ? list.slice(0, most - 1) : list;
  return (
    <ul className="done-list">
      {shown.map((deed) => {
        const Icon = ICONS[deed.kind] ?? Activity;
        const known = amounts(deed, imperial);
        return (
          <li key={deed.id} title={KINDS[deed.kind]}>
            <Icon size={15} />
            <p>
              {(known.length ? known : [KINDS[deed.kind]]).map((text) => (
                <span key={text}>{text}</span>
              ))}
            </p>
          </li>
        );
      })}
      {shown.length < list.length && <li>+{list.length - shown.length}</li>}
    </ul>
  );
}

/** Nothing until Aero knows all activities since `from`. `since` is the first day it knows:
 * every day, if nothing comes from Intervals.icu. */
export function ActivityTotals({ logs, activities, since, from, to, imperial }) {
  const known = !!since && since <= from;
  const rows = useMemo(() => (known ? totals(deeds({ logs, activities, from, to })) : []), [known, logs, activities, from, to]);
  if (!rows.length) return null;
  const sum = (key) => rows.reduce((n, row) => n + row[key], 0);
  const all = sum("count");
  return (
    <ul className="activity-totals" aria-label="Activities">
      <li>
        <p>
          <b>{all}</b> {all === 1 ? "activity" : "activities"}
        </p>
        <small>{amounts({ seconds: sum("seconds") })[0]}</small>
      </li>
      {rows.map(({ kind, count, ...row }) => {
        const Icon = ICONS[kind] ?? Activity;
        return (
          <li key={kind}>
            <p>
              <Icon size={17} />
              {KINDS[kind]} <b>{count}</b>
            </p>
            <small>{amounts({ kind, ...row }, imperial).join(" · ")}</small>
          </li>
        );
      })}
    </ul>
  );
}
