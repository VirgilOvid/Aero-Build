// The Android app's schedule and ride-complete sheets, and the card for an
// interrupted ride.
import React, { useState } from "react";
import { Sheet } from "./AndroidShell";
import { title } from "./Desk.jsx";
import { ZONES, formatTime } from "./IntervalProfileChart";
import { doubtReason } from "./ftp.mjs";
import { RideReview } from "./RideReview.jsx";
import { DateRow, Even, Picks, Row, Switch } from "./Menu.jsx";
import { causeQuestion } from "./causes.mjs";
import { EFFORTS } from "./levels.mjs";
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
      firm
      onClose={onClose}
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
      {/* After the questions, not over them: a tap on a half hidden answer would save the ride */}
      <div className="finish-end">
        <div className="sheet-foot">
          <button disabled={saving} onClick={onSave}>
            {uploads ? "Save and upload" : "Save"}
          </button>
        </div>
        <Row label="Discard ride" tone="danger" disabled={saving} onClick={onDiscard} />
      </div>
    </Sheet>
  );
}

export function InterruptedRide({ ride, resumes, cut, onResume, onSave, onDiscard }) {
  return (
    <section className="menu-rows interrupted" aria-label="Last ride">
      <Row label={resumes && cut ? "Unfinished ride" : "Unsaved ride"} note={`${title(ride.workout)} • ${formatTime(ride.samples.length)}`} />
      <div className="picks">
        <Even columns={resumes ? 3 : 2} all={resumes ? 3 : 2}>
          {resumes && (
            <button type="button" className={cut ? "chip chip-main" : "chip"} onClick={onResume}>
              Resume
            </button>
          )}
          <button type="button" className={cut ? "chip" : "chip chip-main"} onClick={onSave}>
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
