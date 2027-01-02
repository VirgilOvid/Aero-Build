// The desktop's profile and settings, one group at a time. Changes save by themselves.
import React, { useEffect, useState } from "react";
import { useAccount } from "./account.mjs";
import { AccountPanel } from "./Account.jsx";
import { CoachFields, coachPrivacy, CorosFields, FaultSwitch, IntervalsFields, LegalRows, PastRow, PlanSwitch, without } from "./Connections.jsx";
import { Head } from "./Desk.jsx";
import { Diagnostics, InputPanel, MediaPanel } from "./DeskControls.jsx";
import { ZONES, zoneWatts } from "./IntervalProfileChart";
import { CatalogField, ExperienceField, Field, Group, Row, Status, Switch, UnitsField, WeightField } from "./Menu.jsx";
import { PhonePanel } from "./PhoneSync.jsx";
import { PaceFields, SportField } from "./PlanFields.jsx";
import { RideOptions } from "./RideOptions";
import { RiderSettings } from "./Riders.jsx";
import { SpaceSwitch } from "./space/on.jsx";

function Profile({ profile, setProfile, syncing, syncMessage, importedFtp, intervals, onImport, onRampTest }) {
  const change = (values) => setProfile((prev) => ({ ...prev, ...values }));
  const number = (key, label, min, max, unit = "bpm") => (
    <Field
      label={label}
      unit={unit}
      min={min}
      max={max}
      value={profile[key]}
      disabled={syncing}
      onChange={(value) => change({ [key]: value })}
    />
  );
  // Who only runs has little use for it.
  const runner = profile.sport === "run";
  const ftp = (
    <>
      <div className="with-button">
        <Field
          label="FTP"
          note={
            runner
              ? "For rides"
              : profile.saved
                ? (profile.ftp / profile.weightKg).toFixed(2) + " W/kg"
                : "An estimate"
          }
          unit="W"
          min={50}
          max={600}
          value={profile.ftp}
          disabled={syncing}
          onChange={(ftp) => change({ ftp, saved: true })}
        />
        <button type="button" className="btn" onClick={onRampTest}>
          Ramp test
        </button>
      </div>
      {importedFtp && importedFtp !== profile.ftp && (
        <Row
          label={`Use ${importedFtp} W`}
          note="From Intervals.icu"
          disabled={syncing}
          onClick={() => change({ ftp: importedFtp, saved: true })}
        />
      )}
    </>
  );
  return (
    <>
      <div className="menu-rows">
        <Field label="Name" type="text" value={profile.name} disabled={syncing} onChange={(name) => change({ name })} />
        {!runner && ftp}
        <PaceFields profile={profile} onChange={change} />
        <WeightField
          value={profile.weightKg}
          imperial={profile.imperial}
          disabled={syncing}
          onChange={(weightKg) => change({ weightKg })}
        />
        {number("maxHr", "Max heart rate", 90, 240)}
        <SportField value={profile.sport} onChange={(sport) => change({ sport })} />
        <ExperienceField value={profile.experience} onChange={(experience) => change({ experience })} />
        <UnitsField imperial={profile.imperial} onChange={(imperial) => change({ imperial })} />
        {runner && ftp}
        {intervals && (
          <Row
            label={syncing ? "Importing…" : "Import from Intervals.icu"}
            note="Name, weight and heart rate"
            disabled={syncing}
            onClick={onImport}
          />
        )}
      </div>
      <Status text={syncMessage} />
      {!runner && (
        <>
          <h2>Power zones (W)</h2>
          <ol className="zones">
            {Object.values(ZONES).map((z) => (
              <li key={z.id} style={{ borderColor: z.color }} title={z.name}>
                {z.short}
                <small>
                  {zoneWatts(z, profile.ftp)}
                </small>
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}

function Rides({ hw, profile, setProfile, route, fitDir, notify }) {
  return (
    <div className="menu-rows">
      <RideOptions hw={hw} profile={profile} setProfile={setProfile} route={route} />
      <CatalogField profile={profile} setProfile={setProfile} />
      <SpaceSwitch profile={profile} setProfile={setProfile} />
      <Row
        label="Rides folder"
        note={fitDir || "Documents/Aero Rides"}
        value="Open"
        onClick={() =>
          window.aero?.openRidesFolder?.().catch((e) => notify("Could not open the folder: " + e.message))
        }
      />
    </div>
  );
}

function Connections({ p, hw, profile, setProfile, intervalsOn, aiOn, onSwitch, sync, syncing, syncMessage, fitness, planOut, coros }) {
  const { provider, data, settings } = p;
  const own = useAccount();
  const includeProfile = data.includeProfile !== false;
  const key = data.intervals?.trim();
  // Keys are saved when the rider leaves the field, and never while they type.
  // A test can also find the coach's model.
  useEffect(() => {
    if (p.works) p.keep();
  }, [p.works]);
  return (
    <div className="stack" onBlur={(e) => e.target.matches("input, select") && p.keep()}>
      <div className="menu-rows">
        <Row label="Rider data" note="Workout styles, rides from other apps" onClick={() => window.dispatchEvent(new Event("aero-history"))} />
      </div>
      <Group title="Intervals.icu">
        <Switch
          label="Use Intervals.icu"
          note="Loads fitness, uploads rides"
          checked={intervalsOn}
          onChange={onSwitch("useIntervals")}
        />
        {intervalsOn && (
          <>
            <IntervalsFields p={p} />
            <Switch
              label="Upload rides"
              checked={profile.autoUploadIntervals !== false}
              onChange={(autoUploadIntervals) => setProfile((prev) => ({ ...prev, autoUploadIntervals }))}
            />
            {key && <PlanSwitch out={planOut} />}
            <Switch
              label="Update profile"
              note="Name, weight and heart rate"
              checked={includeProfile}
              disabled={syncing}
              onChange={(value) => p.keep({ ...data, includeProfile: value })}
            />
            {(key || !p.icu.on) && (
              <Row
                label={syncing ? "Importing…" : (p.saved && key) || p.icu.signed ? "Import now" : "Connect"}
                note={fitness}
                disabled={!key || syncing}
                onClick={async () => {
                  await p.keep();
                  sync(includeProfile);
                }}
              />
            )}
            {key && <PastRow />}
            {key && (
              <Row
                label="Disconnect"
                note={without(own)}
                tone="danger"
                onClick={() => p.keep({ ...data, intervals: "" })}
              />
            )}
          </>
        )}
      </Group>
      {intervalsOn && <Status text={syncMessage} />}
      <Group title="COROS">
        <CorosFields coros={coros} />
      </Group>
      <Group title="AI coach">
        <Switch
          label="Use an AI coach"
          checked={aiOn}
          onChange={onSwitch("useAi")}
        />
        {aiOn && (
          <>
            <CoachFields p={p} />
            {provider !== "Local" && (
              <Row
                label={p.testing ? "Testing…" : p.ready ? "Test the connection" : "Connect"}
                disabled={p.testing}
                onClick={p.test}
              />
            )}
            {settings.key && (
              <Row
                label="Remove key"
                tone="danger"
                onClick={() =>
                  p.keep({
                    ...data,
                    provider: "Local",
                    providers: { ...data.providers, [provider]: { ...settings, key: "" } },
                  })
                }
              />
            )}
          </>
        )}
      </Group>
      {aiOn && <Status text={p.result || coachPrivacy(p)} />}
      {hw.desktop.vault === false && (
        <p className="sub">Keys can’t be saved. Unlock the system keyring and restart Aero.</p>
      )}
    </div>
  );
}

function About({ hw, version, update, onCheck, onUpdate, locked }) {
  const { ready, percent, canInstall, checking, restarting } = update;
  const latest = update.latest?.replace(/^v/, "");
  const onQuit = update.onQuit && (update.asked || hw.desktop.config.autoUpdate !== false);
  return (
    <div className="stack">
      <div className="menu-rows">
        <div className="menu-row">
          <span className="menu-text">
            <span className="menu-label">Aero {version}</span>
            <span className="menu-note" role="status">
              {update.error ||
                (ready
                  ? latest + (onQuit ? " installs when Aero closes" : " is ready")
                  : percent != null
                    ? `Downloading ${latest} · ${percent}%`
                    : latest
                      ? "New: " + latest
                      : update.looked && !checking && "Up to date")}
            </span>
          </span>
          {ready || (latest && canInstall) ? (
            <button type="button" className="btn go" disabled={restarting || percent != null || locked} onClick={onUpdate}>
              {restarting ? "Restarting…" : ready ? "Restart to update" : percent != null ? "Downloading…" : "Update"}
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              disabled={checking}
              onClick={latest ? () => window.aero.openReleases() : onCheck}
            >
              {checking ? "Checking…" : latest ? "Open GitHub" : "Check for updates"}
            </button>
          )}
        </div>
        {update.automatic && (
          <Switch
            label="Update automatically"
            checked={hw.desktop.config.autoUpdate !== false}
            onChange={(autoUpdate) => hw.configure({ autoUpdate })}
          />
        )}
        <Row label="All versions" note="On GitHub" onClick={() => window.aero.openReleases()} />
        <LegalRows />
        <FaultSwitch />
      </div>
      <Diagnostics hw={hw} />
    </div>
  );
}

const groups = [
  ["profile", "Profile", Profile],
  ["account", "Account and sync", () => <div className="stack"><AccountPanel /><PhonePanel /></div>],
  ["ride", "Ride", Rides],
  ["controls", "Controls", InputPanel],
  ["screens", "Screens and Plex", MediaPanel],
  ["connections", "Connections", Connections],
  ["riders", "Riders", RiderSettings],
  ["about", "About", About],
];

export default function DeskSettings({ at, ...props }) {
  const [group, setGroup] = useState(at || "profile");
  const [, name, Body] = groups.find(([id]) => id === group);
  return (
    <>
      <Head title="Profile and settings" />
      <div className="settings">
        <div className="groups" role="group" aria-label="Settings" data-pad-opens="#settings">
          {groups.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="nav-item"
              aria-current={id === group ? "true" : undefined}
              onClick={() => setGroup(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <section id="settings" aria-label={name}>
          <Body {...props} />
        </section>
      </div>
    </>
  );
}
