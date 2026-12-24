import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import "./desk.css";
import "./select.css";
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
  try {
    const stored = await (window as any).aero?.readProfile();
    for (const [key, value] of Object.entries(stored || {})) {
      localStorage.setItem("aero:" + key, JSON.stringify(value));
    }
  } catch {
    window.alert(
      "Could not load the rider file. Aero will use the existing local profile.",
    );
  }
  createRoot(document.getElementById("root")!).render(<App />);
}
void start();
