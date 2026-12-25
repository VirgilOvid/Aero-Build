// The first page, if several people ride on this computer. It comes before the rest of the
// app, which reads the rider's own files.
import React, { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { WindowButtons } from "./Desk.jsx";
import { usePadNavigation } from "./usePadNavigation.js";

/** With `add`, a new rider starts right away. */
export default function WhoRides({ list, last, add, full, onRider, ...props }) {
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState(props.problem);
  const start = useRef(null);
  usePadNavigation(true, { onBack() {} });
  useEffect(() => start.current?.focus({ preventScroll: true }), []);
  async function go(id) {
    setBusy(id || "first");
    setProblem("");
    try {
      onRider(await (id === "new" ? window.aero.addRider() : window.aero.rideAs(id)));
    } catch (error) {
      setBusy("");
      setProblem(error.message.replace(/^Error invoking.*?: (Error: )?/, ""));
    }
  }
  useEffect(() => {
    if (add) void go("new");
  }, []);
  const at = list.some((one) => one.id === last) ? last : "";
  return (
    <div className="desk who">
      {full && <WindowButtons />}
      <main data-pad-content>
        <h1>Who’s riding?</h1>
        <div className="who-list" data-pad-grid>
          {list.map(({ id, name }) => (
            <button
              key={id}
              ref={id === at ? start : undefined}
              type="button"
              data-pad-first={id === at || undefined}
              data-busy={busy === (id || "first") || undefined}
              disabled={!!busy}
              onClick={() => go(id)}
            >
              <b aria-hidden="true">{name.slice(0, 1).toUpperCase()}</b>
              <span>{name}</span>
            </button>
          ))}
          <button type="button" className="new" disabled={!!busy} onClick={() => go("new")}>
            <b aria-hidden="true">
              <Plus size={34} />
            </b>
            <span>Add rider</span>
          </button>
        </div>
        <p role="status">{problem}</p>
      </main>
    </div>
  );
}
