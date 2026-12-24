// Sync between the phone and the computer: the desktop's panel, and the sheet on
// Android. Each build drops the other one.
import React, { useEffect, useState } from "react";
import { Sheet } from "./AndroidShell";
import { Group, Row, Switch, TextField } from "./Menu.jsx";
import { haptic } from "./platform.mjs";
import { api } from "./services.mjs";

const count = (n, one) => n + " " + one + (n === 1 ? "" : "s");
const when = (last) =>
  last
    ? new Date(last).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
    : "Not yet";

export function PhonePanel() {
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(body) {
    setBusy(true);
    setError("");
    try {
      setState(await api("sync", body));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    send();
  }, []);
  // The code runs out, or a phone uses it.
  const waiting = !!state?.code;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => api("sync").then(setState).catch(() => {}), 1000);
    return () => clearInterval(timer);
  }, [waiting]);
  const problem = error || state?.error;
  return (
    <section>
      <Group title="Phone sync">
        <Switch
          label="Sync with Aero on Android"
          note="Rides and workouts, over the home network"
          checked={state?.on}
          disabled={!state || busy}
          onChange={(on) => send({ action: on ? "on" : "off" })}
        />
        {state?.on &&
          state.phones.map((phone) => (
            <div key={phone.id} className="menu-row">
              <span className="menu-text">
                <span className="menu-label">{phone.name}</span>
                <span className="menu-note">Last sync: {when(phone.last)}</span>
              </span>
              <button type="button" className="btn" disabled={busy} onClick={() => send({ action: "forget", id: phone.id })}>
                Remove
              </button>
            </div>
          ))}
      </Group>
      {problem && (
        <p role="alert" className="warn">
          {problem}
        </p>
      )}
      {state?.on &&
        (waiting ? (
          <div role="group" aria-label="Pair a phone" className="pair">
            <p>On the phone, open Settings, then Computer:</p>
            <dl>
              <dt>Address</dt>
              <dd>{state.addresses.join(" or ") || "No network"}</dd>
              <dt>Code</dt>
              <dd>{state.code}</dd>
            </dl>
            <p className="sub">
              Works once, for {Math.ceil(state.seconds / 60)} min. If the phone can’t connect, allow port 18733 in this
              computer’s firewall.
            </p>
          </div>
        ) : (
          <button type="button" className="btn" disabled={busy} onClick={() => send({ action: "code" })}>
            Pair a phone
          </button>
        ))}
    </section>
  );
}

const summary = ({ received, sent, workouts, skipped, deleted }) =>
  [
    received && `${count(received, "ride")} received`,
    sent && `${count(sent, "ride")} sent`,
    deleted && `${count(deleted, "ride")} deleted`,
    workouts && `${count(workouts, "workout")} updated`,
    skipped && `${count(skipped, "ride")} couldn’t be copied`,
  ]
    .filter(Boolean)
    .join(", ") || "Up to date";

/** onSynced loads the rides and workouts again. */
export function ComputerSheet({ onSynced, onClose }) {
  const { sync } = window.aero;
  const [computer, setComputer] = useState(sync.status);
  const [address, setAddress] = useState(computer?.host || "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [abort] = useState(() => new AbortController());
  // Closing the sheet stops a sync. The next one goes on from there.
  useEffect(() => () => abort.abort(), [abort]);

  async function run(label, work) {
    setBusy(label);
    setMessage("");
    try {
      setMessage((await work()) || "");
    } catch (e) {
      setMessage(e.message);
    } finally {
      setComputer(sync.status());
      setBusy("");
    }
  }
  async function syncNow() {
    try {
      const result = await sync.run({
        signal: abort.signal,
        onProgress: (done, total) => total && setBusy(`Ride ${done} of ${total}`),
      });
      haptic("confirm");
      return summary(result);
    } finally {
      onSynced();
    }
  }
  const start = () =>
    run(computer ? "Syncing…" : "Pairing…", async () => {
      if (!computer) {
        setComputer(await sync.pair(address, code));
        setCode("");
      } else if (address.trim() !== computer.host) sync.move(address);
      return syncNow();
    });

  return (
    <Sheet
      label={computer?.name || "Sync with computer"}
      onClose={onClose}
      footer={
        <button disabled={!!busy || !address.trim() || (!computer && !code.trim())} onClick={start}>
          {busy || (computer ? "Sync now" : "Pair")}
        </button>
      }
    >
      {!computer && (
        <p className="menu-status">On the computer: Settings, then Phone sync.</p>
      )}
      <div className="menu-rows">
        <TextField label="Address" placeholder="192.168.1.20" value={address} onChange={setAddress} />
        {computer ? (
          <>
            <Row label="Last sync" value={when(computer.last)} />
            <Row
              label="Disconnect"
              note="Rides stay on both"
              tone="danger"
              disabled={!!busy}
              onClick={() => run("Disconnecting…", () => sync.leave())}
            />
          </>
        ) : (
          <TextField label="Code" placeholder="XXXX-XXXX-XXXX" value={code} onChange={setCode} />
        )}
      </div>
      {message && (
        <p role="status" className="menu-status">
          {message}
        </p>
      )}
    </Sheet>
  );
}
