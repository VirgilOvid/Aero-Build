import React, { useEffect, useRef, useState } from "react";
import { Choice, Slide, Switch } from "./Menu.jsx";
import { signals, requiredMetric } from "./motion.mjs";
import { android } from "./platform.mjs";

let context;
export async function enableAudio() {
  if (!context || context.state === "closed") context = new AudioContext();
  if (context.state === "suspended") await context.resume();
  return context;
}

export async function beep(second, volume) {
  const ctx = await enableAudio();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const start = ctx.currentTime;
  const duration = second === 1 ? 0.26 : 0.17;
  osc.frequency.value = second === 1 ? 1100 : 820;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime((volume ?? 65) * 0.003, start + 0.012);
  gain.gain.setValueAtTime((volume ?? 65) * 0.003, start + duration * 0.6);
  gain.gain.linearRampToValueAtTime(0, start + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };
  osc.start(start);
  osc.stop(start + duration);
}

export function RideOptions({ profile, setProfile, route, hw }) {
  const [error, setError] = useState("");
  const timers = useRef([]);
  function cancel() {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }
  useEffect(() => cancel, []);
  function preview() {
    cancel();
    setError("");
    for (const n of [3, 2, 1])
      timers.current.push(
        setTimeout(
          () =>
            beep(n, profile.cueVolume).catch(() =>
              setError("Audio unavailable. Check the sound output."),
            ),
          (3 - n) * 1000,
        ),
      );
  }
  function patch(values) {
    cancel();
    setProfile((prev) => ({ ...prev, ...values }));
  }
  const metric = requiredMetric(route);
  const volume = profile.cueVolume ?? 65;
  const opacity = hw?.desktop.config?.miniOpacity ?? 95;
  return (
    <>
      <Switch
        label="Countdown sounds"
        checked={profile.audioCues !== false}
        onChange={(on) => patch({ audioCues: on })}
      />
      <Slide
        label="Volume"
        text={volume + "%"}
        value={volume}
        min={5}
        max={100}
        step={5}
        onChange={(value) => patch({ cueVolume: value })}
      >
        <button type="button" className="menu-action" onClick={preview}>
          Test
        </button>
      </Slide>
      {!android && hw && (
        <Slide
          label="Mini player opacity"
          text={opacity + "%"}
          value={opacity}
          min={40}
          max={100}
          step={1}
          onChange={(miniOpacity) => hw.configure({ miniOpacity })}
        />
      )}
      {error && <p role="alert" className="menu-status">{error}</p>}
      <Switch
        label={android ? "Auto-start" : "Start by pedaling"}
        note="After 10 s of pedaling"
        checked={profile.autoStart}
        onChange={(on) => patch({ autoStart: on })}
      />
      <Switch
        label={android ? "Auto-resume" : "Resume by pedaling"}
        note="After 5 s of pedaling"
        checked={profile.autoResume}
        onChange={(on) => patch({ autoResume: on })}
      />
      {(profile.autoStart || profile.autoResume) && metric === "watts" && (
        <Choice
          label="Detect riding by"
          value={profile.motionSignal || "watts"}
          options={Object.entries(signals)}
          onChange={(value) => patch({ motionSignal: value })}
        />
      )}
    </>
  );
}
