// The desktop's questions: which day, and how the ride was.
import React, { useState } from "react";
import { Dialog, longDay, Numbers, onDay, shortDay, title } from "./Desk.jsx";
import { ZONES } from "./IntervalProfileChart";
import { doubtReason } from "./ftp.mjs";
import { DateRow, Row, Switch } from "./Menu.jsx";
import { causeQuestion, causeText } from "./causes.mjs";
import { RideReview, useRecording } from "./RideReview.jsx";
import { feltText } from "./StartSurvey.jsx";
import { EFFORTS, effortText } from "./levels.mjs";
import { timeOf } from "./totals.mjs";
import { daysToPick, freeDay } from "./planner.mjs";
import { findWorkout, rideKcal } from "./training.mjs";

/** `from` is the day that a planned ride moves away from. */
export function ScheduleDialog({ workout, from, today, plans, library, onAdd, onClose }) {
  const [day, setDay] = useState(() => freeDay(plans, today, from));
  const other = findWorkout(library, plans[day]);
  const replaces = other && day !== from && other.id !== workout.id;
  return (
    <Dialog label={from ? (workout.sport ? "Move" : "Move ride") : "Schedule workout"} onClose={onClose}>
      <p className="sub">{[title(workout), workout.brief].filter(Boolean).join(" · ")}</p>
      <div className="week-picks" role="group" aria-label="Day" data-pad-grid>
        {daysToPick(today, from).map((key) => {
          const planned = findWorkout(library, plans[key]);
          return (
            <button
              key={key}
              type="button"
              aria-label={shortDay(key) + (planned ? ", " + title(planned) : "")}
              aria-pressed={day === key}
              onClick={() => setDay(key)}
            >
              {onDay(key, { weekday: "short" })}
              <b>{+key.slice(8)}</b>
              <i style={{ background: planned && ZONES[planned.zone].color }} />
            </button>
          );
        })}
      </div>
      <div className="menu-rows">
        <DateRow label="Date" value={day} min={today} onChange={setDay} />
      </div>
      {replaces && <p className="sub">Replaces {title(other)}.</p>}
      <button type="button" className="btn go" disabled={!day || day < today || day === from} onClick={() => onAdd(day)}>
        {replaces ? "Replace" : from ? "Move" : "Schedule"}
      </button>
    </Dialog>
  );
}

export function RideCompleteDialog({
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
  const picks = (label, options, value, onPick) => (
    <div className="picks" role="group" aria-label={label} data-pad-grid data-pairs={options.length === 4 || undefined}>
      <span>{label}</span>
      {options.map(([id, name, span]) => (
        <button key={id} type="button" className="btn" style={{ gridColumn: span && `span ${span}` }} aria-pressed={value === id} onClick={() => onPick(id)}>
          {name}
        </button>
      ))}
    </div>
  );
  return (
    <Dialog label="Ride complete" firm onClose={onClose}>
      <p className="sub">{title(ride.workout)}</p>
      <RideReview ride={ride} />
      <Numbers
        large
        rows={[
          [Math.round(ride.elapsedSec / 60), "min"],
          [ride.avgWatts, "W"],
          [ride.earnedTss, "TSS"],
          [rideKcal(ride.avgWatts, ride.elapsedSec), "kcal"],
        ]}
      />
      {picks("Effort", EFFORTS, effort, setEffort)}
      {!test && ratings && picks("Enjoyment", ratings, enjoyment, (id) => setEnjoyment(id === enjoyment ? null : id))}
      {!test && picks(question.label, question.options, cause, (id) => setCause(cause === id ? "" : id))}
      {test && (
        <div className="menu-rows">
          {ramp?.sufficientData ? (
            <Switch
              label={`Use ${ramp.calculatedFtp} W as FTP`}
              note={doubtReason[ramp.doubt] ?? `${Math.round(ramp.ratio * 100)}% of the best minute, ${ramp.mapWatts} W`}
              checked={applyFtp}
              onChange={setApplyFtp}
            />
          ) : (
            <Row label="Test not finished" note="FTP unchanged" />
          )}
        </div>
      )}
      <button type="button" className="btn go big" disabled={saving} onClick={onSave}>
        {uploads ? "Save and upload" : "Save ride"}
      </button>
      <button type="button" className="text-btn" disabled={saving} onClick={onDiscard}>
        Discard ride
      </button>
    </Dialog>
  );
}

/** A ride from the Calendar. */
export function RideDialog({ log, ftp, onClose }) {
  const ride = useRecording(log, ftp);
  return (
    <Dialog label={title(log)} onClose={onClose}>
      <p className="sub">{[longDay(log.dateLabel), log.outside, effortText(log), feltText(log), causeText(log)].filter(Boolean).join(" · ")}</p>
      <Numbers
        large
        rows={[
          timeOf(log.seconds),
          [log.avgWatts, "W"],
          [log.tss, "TSS"],
          [rideKcal(log.avgWatts, log.seconds), "kcal"],
        ]}
      />
      {ride && <RideReview ride={ride} height={150} table />}
      {ride === null && <p className="sub">Details aren’t on this device</p>}
    </Dialog>
  );
}
