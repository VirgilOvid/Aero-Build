import { useEffect, useState } from "react";
import { DIGEST, digest } from "./progress.mjs";
import { faults } from "./faults.mjs";
import { own } from "./own.mjs";
import { recordings } from "./services.mjs";

// Only on this device. Another one, or a restored backup, reads its rides again.
const KEY = "aero:digests";
let kept;
function known() {
  try {
    kept ??= JSON.parse(own.getItem(KEY)) ?? {};
  } catch {
    kept = {};
  }
  return kept;
}
function keep(logs) {
  const ids = new Set(logs.map((log) => log.id));
  kept = Object.fromEntries(Object.entries(kept).filter(([id]) => ids.has(id)));
  try {
    own.setItem(KEY, JSON.stringify(kept));
  } catch {} // Then the next start reads them again.
}

/** The summary of every ride by its id, and how many rides are still to read. */
export function useDigests(logs) {
  const unread = () => logs.filter((log) => known()[log.id]?.v !== DIGEST);
  const [left, setLeft] = useState(() => unread().length);
  useEffect(() => {
    let current = true;
    (async () => {
      const todo = unread();
      setLeft(todo.length);
      for (const [i, { id }] of todo.entries()) {
        const ride = await recordings("get", id).catch(() => null);
        // Without its seconds, a ride still has its FTP.
        kept[id] = { v: ride ? DIGEST : 0 };
        try {
          if (ride?.log) kept[id] = digest(ride);
        } catch (e) {
          faults.note(e); // The other rides still have theirs.
        }
        if (i % 50 === 49) keep(logs);
        if (!current) break;
        if (i % 10 === 9) setLeft(todo.length - i - 1);
      }
      if (todo.length) keep(logs);
      if (current) setLeft(0);
    })();
    return () => {
      current = false;
    };
  }, [logs]);
  return { digests: known(), left };
}
