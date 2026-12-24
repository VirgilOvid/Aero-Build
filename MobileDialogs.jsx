// The Android app's schedule and ride-complete sheets, and the card for an
// interrupted ride.
import React, { useState } from "react";
import { Sheet } from "./AndroidShell";
import { title } from "./Desk.jsx";
import { ZONES, formatTime } from "./IntervalProfileChart";
import { doubtReason } from "./ftp.mjs";
import { RideReview } from "./RideReview.jsx";
import { DateRow, Row, Switch } from "./Menu.jsx";
import { EFFORTS, shortfall } from "./levels.mjs";
import { addDaysStr } from "./planner.mjs";
import { findWorkout, rideKcal } from "./training.mjs";

export const shortDay = (key) =>
  new Date(key + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** The first of the next seven days without a ride, or else tomorrow. */
export const freeDay = (plans, today) => {
  const days = Array.from({ length: 7 }, (_, i) => addDaysStr(today, i));
  return days.find((key) => !plans[key]) ?? days[1];
};

/** `from` is the day that a planned ride moves away from. */
export function ScheduleSheet({ workout, from, today, plans, library, onAdd, onClose }) {
  const [day, setDay] = useState(() => freeDay(plans, today));
  const planned = findWorkout(library, plans[day]);
  return (
    <Sheet
      label={title(workout)}
      onClose={onClose}
      footer={
        <button disabled={!day || day < today || day === from} onClick={() => onAdd(day)}>
          {planned && planned.id !== workout.id ? "Replace" : from ? "Move" : "Schedule"}
        </button>
      }
    >
      <div className="menu-rows">
        <div className="week-picks" role="group" aria-label="Day">
          {Array.from({ length: 7 }, (_, i) => addDaysStr(today, i)).map((key) => {
            const other = findWorkout(library, plans[key]);
            return (
              <button
                key={key}
                type="button"
                aria-label={shortDay(key) + (other ? ", " + title(other) : "")}
                aria-pressed={day === key}
                onClick={() => setDay(key)}
              >
                {new Date(key + "T12:00:00").toLocaleDateString(undefined, { weekday: "narrow" })}
                <b>{+key.slice(8)}</b>
                <i style={{ background: other && ZONES[other.zone].color }} />
              </button>
            );
          })}
        </div>
        <DateRow label="Date" value={day} min={today} onChange={setDay} />
        {planned && planned.id !== workout.id && <Row label={title(planned)} note="Planned that day" />}
      </div>
    </Sheet>
  );
}

export const causes = [
  ["too_hard", "Too hard"],
  ["time", "Short on time"],
  ["hardware", "Equipment"],
  ["nutrition", "Fueling"],
  ["sleep", "Sleep"],
  ["illness", "Illness"],
];
const questions = { early: "Why cut short?", eased: "Why turned down?", paused: "Why paused?" };
/** What the end of a ride asks. "Too hard" is a choice only if the ride did not go as planned. */
export function causeQuestion(ride) {
  const short = ride.workout.isTrainerTest
    ? ""
    : shortfall({ ...ride, seconds: ride.elapsedSec }, ride.workout);
  return {
    label: questions[short] || "Anything wrong?",
    options: short ? causes : causes.filter(([id]) => id !== "too_hard"),
    note: short === "early" || short === "eased" ? "“Too hard” lowers levels and FTP." : "",
  };
}
/** For the ride history. Empty when the rider gave no reason. */
export const causeText = (log) =>
  log.failureCauseCode === "too_hard"
    ? "Too hard"
    : causes.find(([id]) => id === log.failureCauseCode)?.[1] || "";

export function RideCompleteSheet({
  ride,
  ramp,
  applyFtp,
  setApplyFtp,
  effort,
  setEffort,
  cause,
  setCause,
  saving,
  uploads,
  onSave,
  onDiscard,
  onClose,
}) {
  const test = ride.workout.isRampTest;
  const question = causeQuestion(ride);
  return (
    <Sheet
      label="Ride complete"
      onClose={onClose}
      footer={
        <button disabled={saving} onClick={onSave}>
          {uploads ? "Save and upload" : "Save"}
        </button>
      }
    >
      <p className="menu-note">{title(ride.workout)}</p>
      <RideReview ride={ride} height={84} />
      <dl className="ride-facts">
        <div>
          <dt>Time</dt>
          <dd>{formatTime(ride.elapsedSec)}</dd>
        </div>
        <div>
          <dt>Power</dt>
          <dd>{ride.avgWatts ?? "—"} W</dd>
        </div>
        <div>
          <dt>TSS</dt>
          <dd>{ride.earnedTss ?? "—"}</dd>
        </div>
        <div>
          <dt>Calories</dt>
          <dd>{rideKcal(ride.avgWatts, ride.elapsedSec) ?? "—"}</dd>
        </div>
      </dl>
      {/* First on a phone on its side, where there is only room for a few lines */}
      <div className="menu-rows finish-ask">
        <div className="picks" role="group" aria-label="Effort">
          <span className="menu-label">Effort</span>
          {EFFORTS.map(([value, name]) => (
            <button key={value} type="button" className="chip" aria-pressed={effort === value} onClick={() => setEffort(value)}>
              {name}
            </button>
          ))}
        </div>
        {!test && (
          <div className="picks" role="group" aria-label={question.label}>
            <span className="menu-label">{question.label}</span>
            {question.options.map(([value, name]) => (
              <button
                key={value}
                type="button"
                className="chip"
                aria-pressed={cause === value}
                onClick={() => setCause(cause === value ? "" : value)}
              >
                {name}
              </button>
            ))}
            {question.note && <p className="menu-note">{question.note}</p>}
          </div>
        )}
        {test && !ramp?.sufficientData && <Row label="Test not finished" note="FTP unchanged" />}
        {test && ramp?.sufficientData && (
          <Switch
            label={`Use ${ramp.calculatedFtp} W as FTP`}
            note={doubtReason[ramp.doubt] ?? `${Math.round(ramp.ratio * 100)}% of ${ramp.mapWatts} W, best minute`}
            checked={applyFtp}
            onChange={setApplyFtp}
          />
        )}
      </div>
      <div className="menu-rows">
        <Row label="Discard ride" tone="danger" disabled={saving} onClick={onDiscard} />
      </div>
    </Sheet>
  );
}

export function InterruptedRide({ ride, unfinished, onResume, onSave, onDiscard }) {
  return (
    <section className="menu-rows interrupted" aria-label="Last ride">
      <Row label={unfinished ? "Unfinished ride" : "Unsaved ride"} note={`${title(ride.workout)} • ${formatTime(ride.samples.length)}`} />
      <div className="picks">
        {unfinished && (
          <button type="button" className="chip chip-main" onClick={onResume}>
            Resume
          </button>
        )}
        <button type="button" className="chip" onClick={onSave}>
          Save
        </button>
        <button type="button" className="chip" onClick={onDiscard}>
          Discard
        </button>
      </div>
    </section>
  );
}
