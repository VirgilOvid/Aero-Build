// What keeps the phone from finding sensors, and the button that fixes
// it. mobile/pairing.ts asks the phone.
import React, { useEffect, useRef, useState } from "react";
import { iphone } from "./platform.mjs";
import { api } from "./services.mjs";

/** Title, detail and button. */
const HELP = {
  ask: ["Find sensors", "Needs Bluetooth access", "Allow"],
  refused: ["Bluetooth access needed", "", "Ask again"],
  blocked: ["Bluetooth access needed", "Permissions → Nearby devices → Allow", "Open settings"],
  off: ["Bluetooth is off", "", "Turn on"],
  location: ["Location is off", "Needed to scan", "Open settings"],
  unsupported: ["No Bluetooth on this device"],
};
/** Android 11 and older ask for location access instead. */
const LEGACY = {
  ask: ["Find sensors", "Needs location access", "Allow"],
  refused: ["Location access needed", "Needed to scan", "Ask again"],
  blocked: ["Location access needed", "Permissions → Location → Allow", "Open settings"],
};

/** An app can't turn Bluetooth on there. */
const IPHONE = {
  blocked: ["Bluetooth access needed", "Aero → Bluetooth → On", "Open settings"],
  off: ["Bluetooth is off", "Turn on in Settings"],
};

/** Watches the phone while the sensor list is open. Scans as soon as the
 * rider has fixed what was in the way. */
export function usePairing(scan) {
  const [phone, setPhone] = useState({ blocker: "" });
  const [asking, setAsking] = useState(false);
  const fixing = useRef(false);
  const wanted = useRef(false);
  const latest = useRef(scan);
  latest.current = scan;
  async function check(fix) {
    if (fixing.current) return;
    fixing.current = !!fix;
    try {
      const next = await api("bluetooth", { fix });
      if (fixing.current && !fix) return;
      setPhone(next);
      if (next.blocker || !wanted.current) return;
      wanted.current = false;
      latest.current();
    } catch {
      // The next check tries again.
    } finally {
      if (fix) fixing.current = false;
    }
  }
  useEffect(() => {
    const look = () => document.hidden || check();
    look();
    const timer = setInterval(look, 2000);
    return () => {
      clearInterval(timer);
      api("scan", { protocol: "ble", on: false }).catch(() => {});
    };
  }, []);
  return {
    ...phone,
    asking,
    async fix() {
      wanted.current = true;
      setAsking(true);
      await check(phone.blocker);
      setAsking(false);
    },
  };
}

export function PairingHelp({ pairing, busy }) {
  const { blocker, legacy, asking, fix } = pairing;
  const [title, text, label] = (iphone && IPHONE[blocker]) || (legacy && LEGACY[blocker]) || HELP[blocker];
  return (
    <div className="menu-alert" role="status">
      <span className="menu-text">
        <span className="menu-label">{title}</span>
        {text && <span className="menu-note">{text}</span>}
      </span>
      {label && (
        <button className="menu-action" disabled={asking || !!busy} onClick={fix}>
          {label}
        </button>
      )}
    </div>
  );
}

/** Rows keep their place while a scan goes on, so none moves under a finger.
 * New ones go to the end, the strongest signal first. */
export function useOrder(rows) {
  const order = useRef([]);
  const byId = new Map(rows);
  const added = rows.filter(([id]) => !order.current.includes(id));
  order.current = [
    ...order.current.filter((id) => byId.has(id)),
    ...added.map(([id]) => id),
  ];
  return order.current.map((id) => [id, byId.get(id)]);
}
