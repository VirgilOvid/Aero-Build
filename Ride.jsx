import { powerSnapshot, powerWindow, recordedPower } from "./meters.mjs";
import { RideOptions, enableAudio } from "./RideOptions";
import { motionSignal, observeMotion, requiredMetric, signals } from "./motion.mjs";
import React, { useEffect, useRef, useState } from "react";
import { X, Settings2 } from "lucide-react";
import { pressBack, useBack } from "./back.mjs";
import { cancel, later } from "./clock.mjs";
import { Choice, Group, Switch } from "./Menu.jsx";
import MobileDevices, { ControllerButtons } from "./MobileDevices.jsx";
import { android } from "./platform.mjs";
import { WindowButtons } from "./Desk.jsx";
import { usePadNavigation } from "./usePadNavigation";
import { api, recordings } from "./services.mjs";
import { InputPanel, MediaPanel } from "./DeskControls.jsx";
import { SensorPanel } from "./DeskDevices.jsx";
import { readiness } from "./Devices";
import { rideKcal, rideSummary, stepAt, targetPower } from "./training.mjs";

// The app never advances ride time by wall-clock catch-up. Each second needs fresh
// readings and an acknowledged heartbeat. Commands and checkpoints are ordered.
export function useRide({
  hw,
  workout,
  resume,
  profile,
  onFinish,
  showToast,
  elapsedSec,
  setElapsedSec,
  totalSec,
  targetWatts,
  intervals,
  intensityPct,
  feeling,
}) {
  const [isPlaying, playing] = useState(false);
  const [autoHint, setAutoHint] = useState("");
  const [quick, setQuick] = useState(false);
  const [fault, setFault] = useState("");
  const [releasing, setReleasing] = useState(false);
  const [tracePoints, setTrace] = useState(resume?.trace || []);
  const [owner] = useState(() => crypto.randomUUID());
  const runtime = useRef({
    running: false,
    started: !!resume,
    manualOnly: !!resume,
    motion: null,
    generation: 0,
    ending: false,
    command: Promise.resolve(),
    file: Promise.resolve(),
    points: resume?.samples || [],
    minIntensityPct: resume?.minIntensityPct ?? (intensityPct || 100),
    ergBailoutCount: resume?.ergBailoutCount ?? 0,
  });
  const s = runtime.current;
  s.latest = {
    elapsedSec,
    totalSec,
    intervals,
    intensityPct,
    profile,
    hw,
    tracePoints,
  };
  const samples = s.points;
  const windowSize = profile.smoothing || 1;
  const { means, count } = powerWindow(samples, s.segmentStart ?? samples.length, targetWatts);
  const displayed = isPlaying && windowSize > 1 && hw.state.watts != null
    ? means[Math.min(count, windowSize)] ?? hw.state.watts
    : hw.state.watts;
  function checkpoint() {
    if (!samples.length) return s.file;
    const latest = s.latest;
    const record = {
      workout,
      samples: samples.slice(),
      intervals: latest.intervals,
      intensityPct: latest.intensityPct,
      elapsedSec: latest.elapsedSec,
      trace: latest.tracePoints,
      ftp: latest.profile.ftp,
      minIntensityPct: s.minIntensityPct,
      ergBailoutCount: s.ergBailoutCount,
      feeling,
    };
    s.file = s.file
      .then(() => recordings("put", "pending", record))
      .catch((e) => showToast("Could not save the ride so far • " + e.message));
    return s.file;
  }
  function release(manualOnly = true) {
    s.manualOnly = manualOnly;
    s.motion = null;
    setAutoHint("");
    if (s.stopping) return s.stopping;
    const active = s.running;
    if (active && !s.ending && s.latest.elapsedSec > 0) {
      try {
        const cur = stepAt(s.latest.intervals, s.latest.elapsedSec).currentBlock;
        if (cur && cur.pctFtp >= 85 && s.latest.elapsedSec < s.latest.totalSec - 15) {
          s.ergBailoutCount += 1;
        }
      } catch {}
    }
    s.running = false;
    s.generation++;
    cancel(s.timer);
    playing(false);
    if (!active) return checkpoint();
    setReleasing(true);
    if (s.latest.hw.desktop.config.syncPause && s.latest.hw.desktop.open)
      window.aero.media("pauseMedia").catch(() => {});
    s.command = s.command
      .catch(() => {})
      .then(() => api("control", { owner, watts: null }))
      .then((state) => {
        s.latest.hw.update(state);
        if (state.releaseUnconfirmed) throw Error("Release not confirmed");
      })
      .catch(() => {
        setFault("The trainer may still be resisting. Check it.");
        showToast("The trainer may still be resisting. Check it.");
      });
    s.stopping = Promise.all([s.command, checkpoint()]).finally(() => {
      s.stopping = null;
      setReleasing(false);
    });
    return s.stopping;
  }
  async function finish() {
    if (s.ending) return;
    s.ending = true;
    await release();
    if (!samples.length) {
      onFinish(null);
      return;
    }
    onFinish(
      rideSummary({
        workout,
        intervals: s.latest.intervals,
        samples,
        ftp: profile.ftp,
        minIntensityPct: s.minIntensityPct,
        ergBailoutCount: s.ergBailoutCount,
        feeling,
      }),
    );
  }
  function begin(motion) {
    if (s.running || s.stopping || s.ending || s.latest.hw.busy) return;
    const issue = readiness(s.latest.hw.state);
    if (issue) {
      setFault(issue + " • Open Quick settings");
      return;
    }
    setQuick(false);
    setFault("");
    s.segmentStart = samples.length;
    s.running = true;
    s.started = true;
    s.motion = null;
    setAutoHint("");
    if (s.latest.profile.audioCues !== false) enableAudio().catch(()=>{});
    const gen = ++s.generation;
    playing(true);
    let due = performance.now(),
      first = true,
      applied = null,
      lastClock = Date.now();
    async function pulse() {
      if (!s.running || gen !== s.generation) return;
      try {
        const gap = Date.now() - lastClock;
        if (gap > 2900 || gap < 0) throw Error("The ride was interrupted");
        lastClock = Date.now();
        // The first command starts this second. Each subsequent heartbeat
        // records the previous second and sets the target for the next one.
        const { intervals, elapsedSec, profile, intensityPct } = s.latest;
        const step = stepAt(intervals, elapsedSec + (first ? 0 : 1));
        const desired = targetPower(
          step.currentBlock,
          profile.ftp,
          intensityPct,
        );
        s.command = api("control", { owner, watts: desired, start: first, motion: first ? motion : undefined });
        const data = await s.command;
        if (!s.running || gen !== s.generation) return;
        s.latest.hw.update(data);
        if (data[requiredMetric(data.route)] == null || !data.owner)
          throw Error("Sensor signal lost");
        if (Date.now() - lastClock > 2700)
          throw Error("Trainer not responding");
        const previous = applied;
        applied = { desired, intensityPct, command: data.target, phase: data.matchPhase, pair: data.matchPair };
        if (first) {
          first = false;
          due = performance.now();
        } else {
          const now = Date.now();
          if (samples.length && now <= samples.at(-1)[0])
            throw Error("The clock was changed");
          s.minIntensityPct = Math.min(s.minIntensityPct, intensityPct);
          const watts = recordedPower(data);
          samples.push([
            now,
            watts,
            data.hr ?? null,
            data.rpm ?? null,
            data.kph ?? null,
            previous.desired,
            previous.intensityPct,
            powerSnapshot(data, previous, samples.length === s.segmentStart),
          ]);
          const t = s.latest.elapsedSec + 1;
          // The whole ride, so that the chart shows all of it.
          const trace = [
            ...s.latest.tracePoints,
            {
              t,
              watts,
              hr: data.hr ?? null,
              hrNorm: data.hr
                ? Math.min(100, (data.hr / profile.maxHr) * 100)
                : null,
            },
          ];
          s.latest.elapsedSec = t;
          s.latest.tracePoints = trace;
          setElapsedSec(t);
          setTrace(trace);
          if (t >= s.latest.totalSec) {
            await finish();
            return;
          }
          if (samples.length === 1 || samples.length % 10 === 0) checkpoint();
        }
        // Don't manufacture samples in a burst after a slow response.
        due = Math.max(due + 1000, performance.now() + 750);
        s.timer = later(pulse, due - performance.now());
      } catch (e) {
        if (s.running && gen === s.generation) {
          setFault(e.message + " • Paused");
          await release();
        }
      }
    }
    pulse();
  }
  useEffect(() => {
    if (fault.endsWith(" • Open Quick settings") && !readiness(hw.state))
      setFault("");
  }, [hw.state, fault]);
  // Only a fresh status response advances the countdown. A fault, sleep,
  // interrupted session or settings pause requires a deliberate Play action.
  useEffect(() => {
    const enabled = s.started ? profile.autoResume : profile.autoStart;
    const active = enabled && !s.manualOnly && !s.running && !s.stopping &&
      !s.ending && !isPlaying && !quick && !hw.busy && !fault &&
      !document.hidden && !readiness(hw.state);
    const signal = motionSignal(hw.state.route, profile.motionSignal);
    const delay = s.started ? 5 : 10;
    s.motion = active ? observeMotion(s.motion, hw.state, signal, delay, Date.now()) : null;
    if (s.motion?.remaining === 0) {
      begin(signal);
      return;
    }
    const action = s.started ? "Auto-resume" : "Auto-start";
    setAutoHint(active ? action + " • " + signals[signal] + " • " + (s.motion?.remaining ?? delay) + "s" : "");
  }, [hw.state, hw.busy, fault, isPlaying, quick, profile.autoResume, profile.autoStart, profile.motionSignal]);
  function settings() {
    release();
    setQuick(true);
  }
  useEffect(() => {
    window.aero?.ride(true, quick);
  }, [quick]);
  useEffect(() => {
    return () => {
      window.aero?.ride(false, false);
      if (s.running) release();
      cancel(s.timer);
    };
  }, []);
  return {
    isPlaying,
    autoHint,
    quick,
    close: () => setQuick(false),
    settings,
    release,
    begin,
    finish,
    fault,
    tracePoints,
    releasing,
    displayed,
    // As the summary after the ride: none without power for every second.
    kcal: samples.every((row) => Number.isFinite(row[1]))
      ? rideKcal(Math.round(samples.reduce((sum, row) => sum + row[1], 0) / (samples.length || 1)), samples.length)
      : null,
    tenSecondPower: isPlaying && windowSize !== 10 ? means[10] : null,
    hasPoints: !!samples.length,
    samples,
    toggle: () => (s.running ? release(false) : begin()),
  };
}

export function QuickSettings({ ride, hw, profile, setProfile, wide, setWide }) {
  const dialog = useRef(null);
  const [page, setPage] = useState("Sensors");
  const [end, setEnd] = useState(false);
  const close = () => ride.close();
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    el.querySelector("[aria-current]").focus();
    return () => el.close();
  }, []);
  usePadNavigation(true, { dialog, onBack: pressBack });
  useBack(true, close);
  const options = (
    <>
      <Choice
        label="Power shown"
        value={profile.smoothing || 1}
        options={[
          [1, "Live"],
          [3, "3 s average"],
          [10, "10 s average"],
        ]}
        onChange={(value) => setProfile({ ...profile, smoothing: +value })}
      />
      <RideOptions profile={profile} setProfile={setProfile} route={hw.state.route} />
      {!android && <Switch label="Keep a 16:9 shape" note="For a TV or a recording" checked={wide} onChange={setWide} />}
    </>
  );
  return (
    <dialog
      ref={dialog}
      aria-label="Quick settings"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className={
        "aero-quick text-white w-[min(94vw,740px)] max-h-[92vh] rounded-3xl bg-[#101720] border border-white/15 shadow-2xl open:flex flex-col overflow-hidden" +
        (android ? "" : " desk")
      }
    >
      <div className="quick-head sticky top-0 z-20 bg-[#111923]/95 backdrop-blur-xl px-5 py-4 space-y-3 border-b border-white/10">
        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-2 items-center">
            <Settings2 size={20} className="text-emerald-300" />
            <b>Quick settings</b>
            <span className="text-xs text-amber-300">
              {(!android && hw.message) || (ride.releasing ? "Releasing trainer…" : "Workout paused")}
            </span>
          </div>
          <button
            className={android ? "icon-button -mr-2" : "text-btn"}
            aria-label="Close settings and stay paused"
            onClick={close}
          >
            <X size={android ? 22 : 19} />
          </button>
        </div>
        <div className="segments">
          {["Sensors", "Workout", !android && hw.desktop.config?.plexEnabled !== false && "Plex", "Controls"].filter(Boolean).map((name) => (
            <button
              key={name}
              data-pad-page={name}
              aria-current={page === name ? "page" : undefined}
              onClick={() => setPage(name)}
            >
              {name}
            </button>
          ))}
        </div>
        {Object.keys(hw.state.controllers).length > 0 && (
          <p className="text-xs text-slate-300">LB / RB tabs • A selects • B closes</p>
        )}
        {ride.fault && (
          <div role="status" className="text-amber-300 text-xs">
            {ride.fault.replace(" • Open Quick settings", "")}
          </div>
        )}
      </div>
      <div key={page} data-pad-content className="p-4 overflow-y-auto">
        {page === "Sensors" && (
          <fieldset disabled={ride.releasing}>
            {android ? (
              <MobileDevices hw={hw} imperial={profile.imperial} quick />
            ) : (
              <SensorPanel hw={hw} imperial={profile.imperial} />
            )}
          </fieldset>
        )}
        {page === "Workout" &&
          (android ? (
            <div className="menus">
              <Group>{options}</Group>
            </div>
          ) : (
            <div className="menu-rows">{options}</div>
          ))}
        {page === "Plex" && <MediaPanel hw={{ ...hw, quick: true }} />}
        {page === "Controls" &&
          (android ? <div className="menus"><ControllerButtons hw={hw} /></div> : <InputPanel hw={hw} />)}
      </div>
      <div className="quick-foot sticky bottom-0 bg-[#111923]/95 backdrop-blur-xl p-4 border-t border-white/10 flex gap-3 justify-between items-center">
        <button
          className={android ? "action text-rose-300" : "btn danger"}
          disabled={ride.releasing}
          onClick={() => (end ? ride.finish() : setEnd(true))}
        >
          {end ? "Confirm end" : ride.hasPoints ? "End ride" : "Exit workout"}
        </button>
        <div className="flex gap-2">
          {!android && (
            <button className="btn" onClick={close}>
              Stay paused
            </button>
          )}
          <button
            className={android ? "action !bg-emerald-400 !text-slate-950" : "btn go"}
            disabled={!!hw.busy || !!readiness(hw.state) || ride.releasing}
            onClick={() => ride.begin()}
          >
            {ride.hasPoints ? "Resume" : "Start ride"}
          </button>
        </div>
      </div>
      {!android && window.aero && <WindowButtons />}
    </dialog>
  );
}
