// The Android app's schedule and ride-complete sheets, and the card for an
// interrupted ride.
import React, { useState } from "react";
import { Sheet } from "./AndroidShell";
import { title } from "./Desk.jsx";
import { ZONES, formatTime } from "./IntervalProfileChart";
import { doubtReason } from "./ftp.mjs";
import { RideReview } from "./RideReview.jsx";
import { DateRow, Even, Picks, Row, Switch } from "./Menu.jsx";
import { EFFORTS, FINE, toExplain } from "./levels.mjs";
import { daysToPick, freeDay } from "./planner.mjs";
import { findWorkout, rideKcal } from "./training.mjs";

export const shortDay = (key) =>
  new Date(key + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** `from` is the day that a planned ride moves away from. */
export function ScheduleSheet({ workout, from, today, plans, library, onAdd, onClose }) {
  const [day, setDay] = useState(() => freeDay(plans, today, from));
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
          {daysToPick(today, from).map((key) => {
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
/** What the end of a ride asks. "Too hard" is a choice only if the ride did not go as planned. */
export function causeQuestion(ride) {
  const short = ride.workout.isTrainerTest
    ? ""
    : toExplain({ ...ride, seconds: ride.elapsedSec }, ride.workout, ride.samples);
  if (!short) return { label: "Anything wrong?", options: causes.filter(([id]) => id !== "too_hard") };
  if (short === "early") return { label: "Why cut short?", options: causes };
  return { label: "Why did you struggle?", options: [...causes, [FINE, "I didn’t struggle", 3]] };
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
  enjoyment,
  setEnjoyment,
  ratings,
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
        <Picks label="Effort" options={EFFORTS} on={(id) => id === effort} onPick={setEffort} />
        {ratings && !ride.workout.isRampTest && (
          <Picks label="Enjoyment" columns={2} options={ratings} on={(id) => id === enjoyment} onPick={(id) => setEnjoyment(id === enjoyment ? null : id)} />
        )}
        {!test && (
          <Picks label={question.label} options={question.options} on={(id) => id === cause} onPick={(id) => setCause(cause === id ? "" : id)} />
        )}
        {test && !ramp?.sufficientData && <Row label="Test not finished" note="FTP unchanged" />}
        {test && ramp?.sufficientData && (
          <Switch
            label={`Use ${ramp.calculatedFtp} W as FTP`}
            note={doubtReason[ramp.doubt] ?? `${Math.round(ramp.ratio * 100)}% of the best minute, ${ramp.mapWatts} W`}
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
        <Even columns={unfinished ? 3 : 2} all={unfinished ? 3 : 2}>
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
        </Even>
      </div>
    </section>
  );
}
