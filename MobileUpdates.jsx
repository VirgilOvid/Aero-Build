import React, { useEffect, useRef, useState } from "react";
import { Capacitor, CapacitorHttp, registerPlugin } from "@capacitor/core";
import { Group, Row, Switch, Status } from "./Menu.jsx";
import { chooseUpdate, releasesURL } from "./androidUpdates.mjs";

const native = Capacitor.getPlatform() === "android" ? registerPlugin("AeroUpdates") : null;
const key = "aero-android-updates";
function read() {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}
export function useAndroidUpdates(blocked) {
  const [prefs, setPrefs] = useState(read);
  const [offer, setOffer] = useState(null);
  const [phase, setPhase] = useState("");
  const [percent, setPercent] = useState(0);
  const [message, say] = useState("");
  const [dismissed, dismiss] = useState("");
  const checked = useRef(false);
  const locked = useRef(false);
  const disabled = blocked || phase === "checking" || phase === "loading";
  function change(patch) {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {}
      return next;
    });
  }
  async function check(beta = prefs.beta) {
    if (!native || blocked || locked.current) return;
    locked.current = true;
    setPhase("checking");
    say("");
    setOffer(null);
    try {
      const current = await native.current();
      const response = await CapacitorHttp.get({
        url: releasesURL,
        headers: { Accept: "application/vnd.github+json" },
        connectTimeout: 12000,
        readTimeout: 18000,
        responseType: "json",
      });
      if (response.status !== 200) throw Error();
      const next = chooseUpdate(response.data, current, beta);
      setOffer(next);
      change({ last: Date.now() });
      say(next ? "" : "No newer verified Android release on this channel.");
    } catch {
      say("Could not check GitHub. Check your connection and retry.");
    } finally {
      locked.current = false;
      setPhase("");
    }
  }
  useEffect(() => {
    if (!native) return;
    const handle = native.addListener("progress", (e) => setPercent(e.percent));
    return () => {
      handle.then((h) => h.remove());
    };
  }, []);
  useEffect(() => {
    if (!native) return;
    if (blocked) {
      if (phase === "loading") native.cancel().catch(() => {});
      return;
    }
    if (!checked.current && prefs.auto !== false) {
      checked.current = true;
      check();
    }
  }, [blocked, prefs.auto, phase]);
  async function download() {
    if (disabled || locked.current || !offer) return;
    locked.current = true;
    setPhase("loading");
    setPercent(0);
    say("");
    try {
      const { tag, hash, size } = offer;
      await native.download({ tag, hash, size, wifi: prefs.wifi !== false });
      setPhase("ready");
      say("Verified. Android will ask you to confirm installation.");
    } catch (e) {
      say(e.message || "Download failed.");
      setPhase("");
    } finally {
      locked.current = false;
    }
  }
  async function install() {
    if (disabled || phase !== "ready") return;
    try {
      const result = await native.install({ tag: offer.tag });
      say(
        result.permissionNeeded
          ? "Allow installs from Aero, then return here and tap Install again."
          : "Confirm in Android. If cancelled, tap Install to retry.",
      );
    } catch (e) {
      setPhase("");
      say(e.message);
    }
  }
  if (!native) return null;
  return {
    prefs,
    change,
    offer,
    check,
    phase,
    disabled,
    download,
    install,
    percent,
    message,
    blocked,
    cancel: () => native.cancel(),
    hide: () => dismiss(offer?.tag),
    visible: !blocked && offer && dismissed !== offer.tag,
  };
}

export function UpdateSection({ updates: u, version }) {
  if (!u) return null;
  const { prefs, phase, offer, disabled } = u;
  return (
    <Group title="App updates">
      <Row
        label="Installed version"
        value={version}
        note={prefs.last ? "Last checked " + new Date(prefs.last).toLocaleString() : "No successful check yet"}
      />
      <Switch label="Check at startup" checked={prefs.auto !== false} onChange={(auto) => u.change({ auto })} />
      <Switch
        label="Beta releases"
        note={prefs.beta ? "Stable and prerelease builds" : "Stable releases only"}
        checked={!!prefs.beta}
        disabled={disabled}
        onChange={(beta) => {
          u.change({ beta });
          u.check(beta);
        }}
      />
      <Switch
        label="Download on Wi-Fi only"
        checked={prefs.wifi !== false}
        disabled={phase === "loading"}
        onChange={(wifi) => u.change({ wifi })}
      />
      <Row
        label={phase === "checking" ? "Checking GitHub…" : "Check for updates"}
        onClick={() => u.check()}
        disabled={disabled}
      />
      {offer && (
        <>
          <Row label={offer.tag} value={(offer.size / 1e6).toFixed(1) + " MB"} note={offer.beta ? "Beta" : "Stable"} />
          <details style={{ padding: "12px 16px" }}>
            <summary>Release notes</summary>
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{offer.notes}</p>
          </details>
          {phase === "loading" ? (
            <Row label={"Downloading · " + u.percent + "%"} value="Cancel" onClick={u.cancel} />
          ) : phase === "ready" ? (
            <Row label="Install update" disabled={disabled} onClick={u.install} />
          ) : (
            <Row label="Download update" disabled={disabled} onClick={u.download} />
          )}
        </>
      )}
      <Status text={u.blocked ? "Save or finish your ride first." : u.message} />
    </Group>
  );
}
