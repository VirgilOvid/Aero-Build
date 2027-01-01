// The Athlete profile screen of the Android app.
import React, { useState } from "react";
import { AlertCircle, CloudUpload, TrendingUp } from "lucide-react";
import { Sheet } from "./AndroidShell";
import { title } from "./Desk.jsx";
import { ExperienceField, Field, Group, Row, UnitsField, WeightField } from "./Menu.jsx";
import { ZONES, zoneWatts } from "./IntervalProfileChart";
import { workoutOf } from "./MobileRideSheet.jsx";
import { CALLED, PaceFields, runText, SportField } from "./PlanFields.jsx";
import { createRampTestWorkout } from "./planner.mjs";
import { distance, kindOf } from "./totals.mjs";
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

  // Who only runs has little use for it.
  const runner = profile.sport === "run";
  const ftp = (
    <Field
      label="FTP"
      note={runner && "For rides"}
      unit="W"
      min={50}
      max={600}
      value={profile.ftp}
      disabled={syncing}
      onChange={(ftp) => change({ ftp, saved: true })}
    />
  );
  const race = profile.runPace && (runner || profile.sport === "tri") && runText(profile);
  const far = runner && distance(recent.reduce((n, a) => n + ((kindOf(a) === "run" && a.meters) || 0), 0), profile.imperial, "run");

  return (
    <div className="menus menus-wide">
      <div className="menus">
        <header className="profile-head">
          <span className="avatar">{profile.name.slice(0, 2).toUpperCase()}</span>
          <div>
            <h2>{profile.name}</h2>
            <p>
              {[!runner && `${profile.ftp} W • ${(profile.ftp / profile.weightKg).toFixed(2)} W/kg`, race].filter(Boolean).join(" • ")}
            </p>
          </div>
        </header>
        {!profile.saved && !runner && (
          <p className="menu-alert">
            <AlertCircle size={20} /> {profile.ftp} W, estimated
          </p>
        )}
        <Group>
          <Row icon={TrendingUp} label="Progress" note={runner ? "Fitness, distance, race times" : "Fitness, zones, FTP"} onClick={onProgress} />
        </Group>
        <Group title={CALLED[profile.sport ?? "ride"]}>
          <Field label="Name" type="text" value={profile.name} disabled={syncing} onChange={(name) => change({ name })} />
          {!runner && ftp}
          <PaceFields profile={profile} onChange={change} />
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
          <UnitsField imperial={profile.imperial} onChange={(imperial) => change({ imperial })} />
          {runner && ftp}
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
          {!runner && <Row label="Power zones" onClick={() => setZones(true)} />}
        </Group>
      </div>

      <div className="menus">
        <Group title="Last 7 days">
          <Row
            label={[far && far.join(" "), (sum(recent, "seconds") / 3600).toFixed(1) + " h", sum(recent, "tss") + " TSS"].filter(Boolean).join(" • ")}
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
        {(!runner || logs.length > 0) && (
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
        )}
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
