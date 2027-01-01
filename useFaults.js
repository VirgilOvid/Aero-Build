// Asks whether to send reports of errors, and sends them (faults.mjs).
import { useEffect, useSyncExternalStore } from "react";
import { SERVER } from "./account.mjs";
import { askInPage } from "./Ask.jsx";
import { faults } from "./faults.mjs";
import { api } from "./services.mjs";

faults.setup({
  call: (fault) => api("account", { action: "report", server: SERVER, fault }),
  // Nobody tapped anything for this one, so nothing may wait for the answer.
  question: () => askInPage("Send error reports?\n\nThey say where in Aero something failed. No name, no workouts.", "Send"),
});

export const useFaults = () => useSyncExternalStore(faults.subscribe, faults.get);

/** Not while someone is `riding`. */
export function useFaultReports(riding) {
  const waiting = useFaults().waiting.length;
  useEffect(() => {
    // What failed in the desktop's own part, since the last start.
    window.aero?.faults?.().then((list) => list.forEach(faults.add), () => {});
  }, []);
  useEffect(() => {
    if (riding || !waiting) return;
    const timer = setTimeout(() => void faults.settle(), 2000);
    return () => clearTimeout(timer);
  }, [riding, waiting]);
}
