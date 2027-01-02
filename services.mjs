import { android } from "./platform.mjs";
import { noteRides } from "./saved.mjs";

export async function api(op, body = {}, cancel) {
  // The Android app runs the service in-process (mobile/install.ts). The JSON
  // round trip keeps the same copy semantics as the desktop's HTTP service.
  const local = globalThis.__aeroService;
  if (local) {
    cancel?.throwIfAborted();
    const data = await local.call(op, JSON.parse(JSON.stringify(body)));
    return data === undefined ? data : JSON.parse(JSON.stringify(data));
  }
  const res = await fetch("/api/" + op, {
    method: "POST",
    headers: { "X-Aero": "1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.any([
      ...(cancel ? [cancel] : []),
      AbortSignal.timeout(
        op === "import" || op === "icu-login" || op === "coros"
          ? 1210000
          : op === "status"
            ? 3000
            : op === "control"
              ? 13000
              : 65000,
      ),
    ]),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Connection failed");
  return data;
}
export async function video(notify) {
  try {
    await window.aero.open();
  } catch (e) {
    notify("Could not open Plex • " + e.message);
  }
}
export async function recordings(action, id = "", data) {
  const result = await api("record", { action, id, data });
  if (["put", "finish", "delete"].includes(action) && id !== "pending") noteRides(id);
  return result;
}
export async function download(data, filename) {
  if (android) {
    // A WebView can't download. FileSheet in Files.jsx takes it from here.
    await window.aero.exportFile(filename, data);
    window.dispatchEvent(new CustomEvent("aero:file", { detail: filename }));
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([data], { type: "application/octet-stream" }),
  );
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export const speed = (kph, imperial) =>
  kph == null ? "—" : (kph * (imperial ? 0.621371192 : 1)).toFixed(1);
