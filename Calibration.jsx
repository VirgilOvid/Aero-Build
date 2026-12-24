// Spin down of a trainer and zero offset of a power meter. The service does the
// work (calibration.py, mobile/calibration.ts), and this says what to do next.
import React, { useEffect, useRef, useState } from "react";
import { Sheet } from "./AndroidShell.jsx";
import { Dialog } from "./Desk.jsx";
import { meterRoles } from "./meters.mjs";
import { android } from "./platform.mjs";
import { api, speed } from "./services.mjs";

/** The name of the button, or nothing for a sensor that has no calibration. */
export const calibrates = (kind) =>
  kind === "trainer" ? "Spin down" : meterRoles.includes(kind) ? "Calibrate" : "";

function words(kind, state, kph, imperial) {
  const spin = kind === "trainer";
  const unit = imperial ? " mph" : " km/h";
  switch (state?.step) {
    case undefined:
      return spin
        ? ["Ride 10 minutes first", "The trainer must be warm."]
        : ["Feet off the pedals", "One crank straight down. Don't touch it."];
    case "start":
      return [spin ? "Keep pedaling…" : "Keep the crank still…"];
    case "faster":
      return [
        state.target ? "Pedal up to " + Math.ceil(speed(state.target, imperial)) + unit : "Pedal faster",
        kph != null && "Now " + speed(kph, imperial) + unit,
      ];
    case "coast":
      return ["Stop pedaling", "Let it slow down by itself."];
    case "done":
      return [
        "Done",
        state.offset != null ? "Zero offset " + state.offset : state.seconds && "Took " + state.seconds + " s",
      ];
    default:
      return [state.error];
  }
}

export default function Calibration({ kind, imperial, onClose }) {
  const [state, setState] = useState(null);
  const [kph, setKph] = useState(null);
  const work = useRef(null);
  const step = state?.step;
  const running = !!step && step !== "done" && step !== "failed";
  // Closing stops it, also when it was only just asked for.
  useEffect(() => () => void work.current?.finally(() => api("calibrate").catch(() => {})), []);
  function show(s) {
    setState(s.calibration);
    setKph(s.raw.trainer?.kph);
  }
  // The services name the operation first: "Calibrate • Signal lost".
  const fail = (e) => setState({ step: "failed", error: e.message.split(" • ").at(-1) });
  function begin() {
    setState({ step: "start" });
    work.current = api("calibrate", { kind }).then(show, fail);
  }
  useEffect(() => {
    if (!running) return;
    let on = true;
    let timer;
    async function look() {
      await work.current;
      try {
        const s = await api("status");
        if (on) show(s);
      } catch (e) {
        if (on) fail(e);
      }
      if (on) timer = setTimeout(look, 400);
    }
    timer = setTimeout(look, 200);
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [running]);
  const [text, note] = words(kind, state, kph, imperial);
  const button =
    running || step === "done" ? (
      <button type="button" className={running ? "btn quiet" : "btn go"} onClick={onClose}>
        {running ? "Cancel" : "Close"}
      </button>
    ) : (
      <button type="button" className="btn go" onClick={begin}>
        {step ? "Try again" : "Start"}
      </button>
    );
  const body = (
    <div role="status" className="calibration" data-step={step}>
      <b>{text}</b>
      {note && <span>{note}</span>}
    </div>
  );
  return android ? (
    <Sheet label={calibrates(kind)} onClose={onClose} footer={button}>
      {body}
    </Sheet>
  ) : (
    <Dialog label={calibrates(kind)} onClose={onClose}>
      {body}
      <div>{button}</div>
    </Dialog>
  );
}
