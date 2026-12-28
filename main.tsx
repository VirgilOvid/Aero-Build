import React from "react";
import { createRoot } from "react-dom/client";
import { forget, own, ownBy } from "./own.mjs";
import { WindowButtons } from "./Desk.jsx";
import { android } from "./platform.mjs";
import WhoRides from "./WhoRides.jsx";
import "./styles.css";
import "./desk.css";
import "./select.css";
import "./space/space.css";
import "./space/look.css";
import "./space/desk.css";
window.addEventListener("error", (event) =>
  (window as any).aero?.uiError(event.lineno, event.colno),
);
window.addEventListener("unhandledrejection", () =>
  (window as any).aero?.uiError(0, 0),
);
async function start() {
  // Only the Android build (vite --mode mobile) includes the in-app service.
  if (import.meta.env.MODE === "mobile") await import("./mobile/install.ts");
  const { aero } = window as any;
  const root = createRoot(document.getElementById("root")!);
  const show = (page: React.ReactNode) =>
    root.render(
      <>
        {page}
        {aero && !android && <WindowButtons />}
      </>,
    );
  if (aero?.riders) {
    const { now, gone, ...rest } = await aero.riders();
    forget(gone);
    if (gone) await import("idb-keyval").then(m => m.del(gone + ":rider-history-v1")).catch(() => window.alert("Could not clear removed rider history. Check device storage."));
    ownBy(
      now ??
        (await new Promise<string>((onRider) =>
          show(<WhoRides {...rest} onRider={onRider} />),
        )),
    );
  }
  try {
    const stored = await aero?.readProfile();
    for (const [key, value] of Object.entries(stored || {})) {
      own.setItem("aero:" + key, JSON.stringify(value));
    }
  } catch {
    window.alert(
      "Could not load the rider file. Aero will use the existing local profile.",
    );
  }
  // Not before the rider is known, because it reads the rider's files.
  const { default: App } = await import("./App");
  show(<App />);
}
void start();
