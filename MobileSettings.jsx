// The Settings screen of the Android app, and the sheets for its accounts.
import React, { useState } from "react";
import { useAccount } from "./account.mjs";
import { Sheet } from "./AndroidShell";
import { UpdateSection } from "./MobileUpdates.jsx";
import { BackupSection } from "./Files.jsx";
import { CoachFields, coachPrivacy, CorosFields, FaultSwitch, IntervalsFields, LegalRows, PastRow, PlanSwitch, without } from "./Connections.jsx";
import { CatalogField, Group, Row, Status, Switch } from "./Menu.jsx";
import { ComputerSheet } from "./PhoneSync.jsx";
import { coaches } from "./Providers";
import { RideOptions } from "./RideOptions";
import { SpaceSwitch } from "./space/on.jsx";

/** The switch comes first. Turned off, Aero neither uses nor shows the connection,
 * and keeps the key. Keys are saved when the sheet closes. */
export function IntervalsSheet({ p, on, onSwitch, sync, syncing, syncMessage, onClose }) {
  const { data } = p;
  const own = useAccount();
  const includeProfile = data.includeProfile !== false;
  const key = data.intervals?.trim();
  return (
    <Sheet
      label="Intervals.icu"
      onClose={() => {
        p.keep();
        onClose();
      }}
      footer={
        on && (key || !p.icu.on) && (
          <button
            disabled={!key || syncing}
            onClick={async () => {
              await p.keep();
              sync(includeProfile);
            }}
          >
            {syncing ? "Importing…" : (key && p.saved) || p.icu.signed ? "Import now" : "Connect"}
          </button>
        )
      }
    >
      <div className="menu-rows">
        <Switch label="Use Intervals.icu" checked={on} onChange={onSwitch} />
        {on && (
          <>
            <IntervalsFields p={p} />
            <Switch
              label="Update profile"
              note="Name, weight and heart rate"
              checked={includeProfile}
              disabled={syncing}
              onChange={(value) => p.set({ ...data, includeProfile: value })}
            />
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
      </div>
      {on && <Status text={syncMessage} />}
    </Sheet>
  );
}

export function CorosSheet({ coros, onClose }) {
  return (
    <Sheet label="COROS" onClose={onClose}>
      <div className="menu-rows">
        <CorosFields coros={coros} />
      </div>
    </Sheet>
  );
}

export function CoachSheet({ p, on, onSwitch, onClose }) {
  const { provider, data, settings } = p;
  return (
    <Sheet
      label="AI coach"
      onClose={() => {
        p.keep();
        onClose();
      }}
      footer={
        on &&
        provider !== "Local" && (
          <button disabled={p.testing} onClick={p.test}>
            {p.testing ? "Connecting…" : p.ready ? "Test" : "Connect"}
          </button>
        )
      }
    >
      <div className="menu-rows">
        <Switch label="Use an AI coach" checked={on} onChange={onSwitch} />
        {on && (
          <>
            <CoachFields p={p} />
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
      </div>
      {on && (
        <Status text={p.result || coachPrivacy(p)} />
      )}
    </Sheet>
  );
}

export default function MobileSettings({
  updates,
  profile,
  setProfile,
  route,
  provider,
  intervalsOn,
  planOut,
  coros,
  aiOn,
  onAccount,
  version,
  onRestore,
  onSynced,
  notify,
}) {
  const connected = intervalsOn && !!provider.data.intervals?.trim();
  const [syncOpen, setSyncOpen] = useState(false);
  const own = useAccount();
  return (
    <div className="menus">
      <Group title="Riding">
        <RideOptions profile={profile} setProfile={setProfile} route={route} />
        <CatalogField profile={profile} setProfile={setProfile} />
        <SpaceSwitch profile={profile} setProfile={setProfile} />
      </Group>
      <Group title="Accounts">
        <Row label="Rider data" note="Workout styles, rides from other apps" onClick={() => window.dispatchEvent(new Event("aero-history"))} />
        <Row
          label="Aero account"
          note={own.again && "Signed out"}
          value={!own.on ? "Sign in" : own.busy ? "Syncing…" : own.problem ? "Not synced" : "On"}
          onClick={() => onAccount("account")}
        />
        <Row
          label="Intervals.icu"
          value={!intervalsOn ? "Off" : connected ? "Connected" : "Connect"}
          onClick={() => onAccount("intervals")}
        />
        {connected && (
          <Switch
            label="Upload rides"
            note="After each ride"
            checked={profile.autoUploadIntervals !== false}
            onChange={(on) => setProfile((prev) => ({ ...prev, autoUploadIntervals: on }))}
          />
        )}
        {connected && <PlanSwitch out={planOut} />}
        <Row label="COROS" value={coros.signed ? "Connected" : "Connect"} onClick={() => onAccount("coros")} />
        <Row
          label="AI coach"
          value={!aiOn ? "Off" : provider.ready ? coaches[provider.provider] : "Set up"}
          onClick={() => onAccount("coach")}
        />
        <Row
          label="Computer"
          value={window.aero.sync.status()?.name || "Connect"}
          onClick={() => setSyncOpen(true)}
        />
      </Group>
      <BackupSection notify={notify} onRestore={onRestore} elsewhere={own.on && !!own.last} />
      <UpdateSection updates={updates} version={version} />
      <Group title="About">
        {!updates && <Row label="Version" value={version} />}
        <LegalRows />
        <FaultSwitch />
      </Group>
      {syncOpen && <ComputerSheet onSynced={onSynced} onClose={() => setSyncOpen(false)} />}
    </div>
  );
}
