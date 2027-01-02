// A ridden ride on the Android app: what was planned, what was done, and its files.
import React, { useState } from "react";
import { Check, CloudUpload } from "lucide-react";
import { Sheet } from "./AndroidShell";
import { shortDay, title } from "./Desk.jsx";
import { IntervalProfileChart, formatTime } from "./IntervalProfileChart";
import { Row } from "./Menu.jsx";
import { causeText } from "./causes.mjs";
import { RideReview, useRecording } from "./RideReview.jsx";
import { effortText } from "./levels.mjs";
import { sourceOf } from "./outside.mjs";
import { feltText } from "./StartSurvey.jsx";
import { findWorkout, rideKcal } from "./training.mjs";

/** The workout of a ride, or its name alone when that is gone from the Library. */
export const workoutOf = (log, library) =>
  findWorkout(library, log.workoutId) || { name: log.name, zone: 1, intervals: [] };

const exports = [
  ["fit", "FIT", "For Garmin, Strava and others"],
  ["tcx", "TCX", "Older format"],
  ["sensors", "Sensor data", "CSV, every second"],
  ["erg", "Interval report", "CSV, target and actual power"],
];

export function RideSheet({ log, workout, ftp, busy, uploads, onExport, onDelete, onForget, onClose }) {
  const [sharing, setSharing] = useState(false);
  const ride = useRecording(log, ftp);
  // Until it's read, and for rides without power.
  const plan = workout.intervals.length > 0 && (
    <IntervalProfileChart intervals={workout.intervals} ftp={log.ftp ?? ftp} height={110} mode="compact" />
  );
  return (
    <Sheet label={title(workout)} onClose={onClose}>
      <p className="menu-note">
        {[shortDay(log.dateLabel), log.outside, effortText(log), feltText(log), causeText(log)].filter(Boolean).join(" • ")}
      </p>
      <RideReview ride={ride} table other={plan || null} />
      <dl className="ride-facts">
        {[
          ["Time", formatTime(log.seconds)],
          ["Power", (log.avgWatts ?? "—") + " W"],
          ["TSS", log.tss ?? "—"],
          ["IF", log.ifVal?.toFixed(2) ?? "—"],
          ["Calories", rideKcal(log.avgWatts, log.seconds) ?? "—"],
        ].map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="menu-rows">
        {log.outside && <Row icon={Check} label={"From " + sourceOf(log)} />}
        {log.outside && <Row label="Don’t count" tone="danger" onClick={() => onForget(log)} />}
        {!uploads || log.outside ? null : log.uploaded ? (
          <Row icon={Check} label="On Intervals.icu" />
        ) : (
          <Row
            icon={CloudUpload}
            label={busy ? "Uploading…" : "Upload to Intervals.icu"}
            disabled={busy}
            onClick={() => onExport(log, true)}
          />
        )}
        {!log.outside && <Row label="Share or save" value={sharing ? "" : "FIT, TCX, CSV"} onClick={() => setSharing(!sharing)} />}
        {sharing &&
          exports.map(([format, name, note]) => (
            <Row key={format} label={name} note={note} disabled={busy} onClick={() => onExport(log, false, format)} />
          ))}
        {!log.outside && <Row label="Delete ride" tone="danger" disabled={busy} onClick={() => onDelete(log)} />}
      </div>
    </Sheet>
  );
}
