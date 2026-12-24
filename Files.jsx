// Files on Android: share or save one, back up, restore. The desktop build drops
// this file.
import React, { useEffect, useRef, useState } from "react";
import { FolderDown, Share2 } from "lucide-react";
import { Sheet } from "./AndroidShell";
import { Group, Row, Switch } from "./Menu.jsx";
import { haptic } from "./platform.mjs";

const count = (n, one) => n + " " + one + (n === 1 ? "" : "s");

/** Opens when a file is ready in the app's cache: an export or a backup. */
export function FileSheet({ notify }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const open = (e) => setName(e.detail);
    window.addEventListener("aero:file", open);
    return () => window.removeEventListener("aero:file", open);
  }, []);
  async function save() {
    setBusy(true);
    try {
      if (!(await window.aero.saveFile(name)).saved) return;
      setName("");
      haptic("confirm");
      notify("Saved " + name);
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    name && (
      <Sheet label="File ready" onClose={() => setName("")}>
        <p className="selectable menu-status">{name}</p>
        <div className="menu-rows">
          <Row
            icon={Share2}
            label="Share"
            disabled={busy}
            onClick={() => window.aero.shareFile(name).catch((e) => notify(e.message))}
          />
          <Row icon={FolderDown} label={busy ? "Saving…" : "Save"} disabled={busy} onClick={save} />
        </div>
        {name.endsWith(".gz") && (
          <p className="menu-status">Not encrypted, so keep it private. No API keys inside.</p>
        )}
      </Sheet>
    )
  );
}

function Progress({ label, done, total, onCancel }) {
  return (
    <Sheet label={label} onClose={onCancel}>
      <progress aria-label={label} value={done ?? 0} max={total || 1} />
      <p role="status" className="text-sm text-slate-300">
        {total ? `Ride ${done} of ${total}` : "Reading…"}
      </p>
      <button className="action" onClick={onCancel}>
        Cancel
      </button>
    </Sheet>
  );
}

/** onRestore loads every screen again, because a restore changes what they show.
 * `elsewhere`: the account has the rides too. */
export function BackupSection({ notify, onRestore, elsewhere }) {
  const [task, setTask] = useState(null);
  const [settings, setSettings] = useState(true);
  const picker = useRef(null);
  const abort = useRef(null);
  useEffect(() => () => abort.current?.abort(), []);

  /** Runs one step in a sheet. Closing the sheet cancels it. */
  async function run(label, work, cancelled) {
    const { signal } = (abort.current = new AbortController());
    const onRide = (done, total) => setTask({ label, done, total });
    setTask({ label });
    try {
      return await work({ signal, onRide });
    } catch (e) {
      notify(signal.aborted ? cancelled : e.message);
    } finally {
      setTask(null);
    }
  }
  const backUp = () =>
    run(
      "Backing up",
      async (options) => {
        const name = await window.aero.backup(options);
        window.dispatchEvent(new CustomEvent("aero:file", { detail: name }));
      },
      "Backup cancelled",
    );
  async function choose(file) {
    const found = await run(
      "Checking the backup",
      ({ signal }) => window.aero.checkBackup(file, signal),
      "Restore cancelled",
    );
    if (!found) return;
    setSettings(found.settings);
    setTask({ file, found });
  }
  async function restore({ file, found }) {
    const done = await run(
      "Restoring",
      async (options) => {
        await window.aero.restoreBackup(file, found, { ...options, settings });
        return true;
      },
      "Restore cancelled. Nothing was changed.",
    );
    if (!done) return;
    haptic("confirm");
    onRestore(
      `Restored ${count(found.newRides.length, "ride")} and ${count(found.newWorkouts, "workout")}` +
        (settings ? ", with calendar, plan and profile" : ""),
    );
  }

  const found = task?.found;
  const onPhone = found && found.rides - found.newRides.length;
  const nothing = found && !found.newRides.length && !found.newWorkouts && !settings;
  return (
    <>
      <Group title="Backup">
        <Row
          label="Back up"
          note={!elsewhere && !window.aero.sync.status()?.last && "Rides are only on this device"}
          disabled={!!task}
          onClick={backUp}
        />
        <Row label="Restore" disabled={!!task} onClick={() => picker.current.click()} />
        <input
          type="file"
          hidden
          aria-label="Backup file"
          ref={picker}
          onChange={(e) => {
            const [file] = e.target.files;
            e.target.value = "";
            if (file) choose(file);
          }}
        />
      </Group>
      {task?.label && <Progress {...task} onCancel={() => abort.current.abort()} />}
      {found && (
        <Sheet
          label="Restore this backup?"
          onClose={() => setTask(null)}
          footer={
            <button disabled={nothing} onClick={() => restore(task)}>
              {nothing ? "Nothing new to restore" : "Restore"}
            </button>
          }
        >
          <div className="menu-rows">
            {found.created && (
              <Row label="Made" value={new Date(found.created).toLocaleDateString()} />
            )}
            <Row
              label="New rides"
              note={onPhone > 0 && onPhone + " already here"}
              value={found.newRides.length}
            />
            <Row label="New workouts" value={found.newWorkouts} />
            {found.settings && (
              <Switch
                label="Replace my settings"
                note="Calendar, plan and profile"
                checked={settings}
                onChange={setSettings}
              />
            )}
          </div>
          {found.unreadable > 0 && (
            <p className="menu-status">{count(found.unreadable, "damaged item")} will be left out.</p>
          )}
        </Sheet>
      )}
    </>
  );
}
