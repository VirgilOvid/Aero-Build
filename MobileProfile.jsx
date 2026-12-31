// The Athlete profile screen of the Android app.
import React, { useState } from "react";
import { AlertCircle, CloudUpload, TrendingUp } from "lucide-react";
import { Sheet } from "./AndroidShell";
import { title } from "./Desk.jsx";
import { ExperienceField, Field, Group, Row, UnitsField, WeightField } from "./Menu.jsx";
import { ZONES, zoneWatts } from "./IntervalProfileChart";
import { workoutOf } from "./MobileRideSheet.jsx";
import { CALLED, SportField } from "./PlanFields.jsx";
import { createRampTestWorkout } from "./planner.mjs";
import { dayKey } from "./training.mjs";

const date = (key, options = { weekday: "short", month: "short", day: "numeric" }) =>
  new Date(key + "T12:00:00").toLocaleDateString(undefined, options);

export default function MobileProfile({
  profile,
  setProfile,
  syncing,
  syncMessage,
  importedFtp,
  intervalsOn,
  connected,
  onImport,
  onUseFtp,
  onRampTest,
  status,
  rampRate,
  logs,
  recentLogs,
  elsewhere,
  library,
  sending,
  exportRide,
  onProgress,
  onOpen,
}) {
  const [all, setAll] = useState(false);
  const [zones, setZones] = useState(false);
  const change = (values) => setProfile((prev) => ({ ...prev, ...values }));
  const queued = logs.filter((l) => l.queued);
  // As in the Calendar, also what only another app has.
  const recent = [...recentLogs, ...elsewhere.filter((a) => a.day >= dayKey(-6) && a.day <= dayKey(0))];
  const sum = (rides, key) => Math.round(rides.reduce((n, ride) => n + (ride[key] || 0), 0));
  const days = Array.from({ length: 7 }, (_, i) => {
    const key = dayKey(i - 6);
    return [key, sum(recent.filter((l) => (l.dateLabel ?? l.day) === key), "tss")];
  });
  const most = Math.max(1, ...days.map(([, tss]) => tss));

  return (
    <div className="menus menus-wide">
      <div className="menus">
        <header className="profile-head">
          <span className="avatar">{profile.name.slice(0, 2).toUpperCase()}</span>
          <div>
            <h2>{profile.name}</h2>
            <p>
              {profile.ftp} W • {(profile.ftp / profile.weightKg).toFixed(2)} W/kg
            </p>
          </div>
        </header>
        {!profile.saved && (
          <p className="menu-alert">
            <AlertCircle size={20} /> {profile.ftp} W, estimated
          </p>
        )}
        <Group>
          <Row icon={TrendingUp} label="Progress" note="Fitness, zones, FTP" onClick={onProgress} />
        </Group>
        <Group title={CALLED[profile.sport ?? "ride"]}>
          <Field label="Name" type="text" value={profile.name} disabled={syncing} onChange={(name) => change({ name })} />
          <Field
            label="FTP"
            unit="W"
            min={50}
            max={600}
            value={profile.ftp}
            disabled={syncing}
            onChange={(ftp) => change({ ftp, saved: true })}
          />
          <WeightField
            imperial={profile.imperial}
            value={profile.weightKg}
            disabled={syncing}
            onChange={(weightKg) => change({ weightKg })}
          />
          <SportField value={profile.sport} onChange={(sport) => change({ sport })} />
          <ExperienceField value={profile.experience} onChange={(experience) => change({ experience })} />
          <Field
            label="Max heart rate"
            unit="bpm"
            min={90}
            max={240}
            value={profile.maxHr}
            disabled={syncing}
            onChange={(maxHr) => change({ maxHr })}
          />
          <Field
            label="Resting heart rate"
            unit="bpm"
            min={25}
            max={160}
            value={profile.restingHr}
            disabled={syncing}
            onChange={(restingHr) => change({ restingHr })}
          />
          <UnitsField imperial={profile.imperial} onChange={(imperial) => change({ imperial })} />
        </Group>
        <Group>
          <Row label="Ramp test" note="Finds FTP" onClick={() => onRampTest(createRampTestWorkout(profile.ftp))} />
          {intervalsOn && (
            <Row
              label={connected ? "Import from Intervals.icu" : "Connect Intervals.icu"}
              note={syncing ? "Importing…" : syncMessage}
              disabled={syncing}
              onClick={onImport}
            />
          )}
          {importedFtp && importedFtp !== profile.ftp && (
            <Row label={"Use " + importedFtp + " W"} note="FTP from Intervals.icu" disabled={syncing} onClick={onUseFtp} />
          )}
          <Row label="Power zones" onClick={() => setZones(true)} />
        </Group>
      </div>

      <div className="menus">
        <Group title="Last 7 days">
          <Row
            label={`${sum(recent, "tss")} TSS • ${(sum(recent, "seconds") / 3600).toFixed(1)} h`}
            note={
              typeof rampRate === "number"
                ? `Fitness ${rampRate > 0 ? "+" : ""}${rampRate} this week`
                : status
            }
          />
          <div className="menu-row day-bars">
            {days.map(([key, tss]) => (
              <span key={key} aria-label={date(key) + ": " + tss + " TSS"}>
                <b>{tss || ""}</b>
                <i style={{ height: 4 + (tss / most) * 52 + "px" }} className={tss ? "on" : ""} />
                {date(key, { weekday: "narrow" })}
              </span>
            ))}
          </div>
        </Group>
        <Group
          title="Rides"
          action={
            logs.length > recentLogs.length && (
              <button type="button" onClick={() => setAll(!all)}>
                {all ? "Last 7 days" : "All " + logs.length}
              </button>
            )
          }
        >
          {queued.length > 0 && (
            <Row
              icon={CloudUpload}
              label={queued.length === 1 ? "1 ride to upload" : queued.length + " rides to upload"}
              note={sending ? "Uploading…" : "Try again"}
              disabled={!!sending}
              onClick={async () => {
                for (const log of queued) await exportRide(log, true);
              }}
            />
          )}
          {(all ? logs : recentLogs).map((log) => {
            const workout = workoutOf(log, library);
            return (
              <button key={log.id} type="button" className="menu-row" onClick={() => onOpen(log.id)}>
                <i className="zone-dot" style={{ background: ZONES[workout.zone].color }} />
                <span className="menu-text">
                  <span className="menu-label">{title(workout)}</span>
                  <span className="menu-note">
                    {[date(log.dateLabel), workout.brief, `${Math.round(log.seconds / 60)} min`].filter(Boolean).join(" • ")}
                  </span>
                </span>
                <span className="menu-value">{log.tss ?? "—"} TSS</span>
              </button>
            );
          })}
          {!all && !recentLogs.length && <Row label="No rides this week" />}
        </Group>
      </div>

      {zones && (
        <Sheet label="Power zones" onClose={() => setZones(false)}>
          <div className="menu-rows">
            {Object.values(ZONES).map((z) => (
              <div key={z.id} className="menu-row">
                <i className="zone-dot" style={{ background: z.color }} />
                <span className="menu-text">
                  <span className="menu-label">{z.name}</span>
                </span>
                <span className="menu-value">
                  {zoneWatts(z, profile.ftp)} W
                </span>
              </div>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}
