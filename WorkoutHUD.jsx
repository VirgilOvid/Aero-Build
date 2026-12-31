import { beep } from "./RideOptions";
import React, {
  useState,
  useMemo,
  useCallback,
  useRef,
  useEffect,
} from "react";
import { title, useRemembered } from "./Desk.jsx";
import DeskRide from "./DeskRide.jsx";
import MiniRide from "./MiniRide.jsx";
import { useBars } from "./rideBars.mjs";
import { useRideEnd } from "./rideEnd.js";
import { endRamp } from "./planner.mjs";
import { addEffort, addMinute, partsOf, stepAt, targetPower } from "./training.mjs";
import { NOT_CONTROLLED, notControlled, readiness } from "./Devices";
import { AGAIN, pedaling, pressedAgain } from "./motion.mjs";
import { QuickSettings, useRide } from "./Ride";
import { useBack } from "./back.mjs";
import MobileRide from "./MobileRide";
import { android, haptic } from "./platform.mjs";
import { formatTime, ZONES } from "./IntervalProfileChart";
import { COLORS } from "./space/colors.js";

/** Power this close to the target, as a part of it, is on target. */
const LOCKED = 0.03;
const ASK = "Press again to pause";
export default function WorkoutHUD({
  workout,
  initialScale,
  sessionFtp,
  hw,
  resume,
  feeling,
  setProfile,
  profile,
  onFinish,
  showToast,
}) {
  const [intervals, setIntervals] = useState(
    resume?.intervals || workout.intervals,
  );
  const [wide, setWide] = useRemembered("rideWide", false); // Desktop: keep 16:9
  const [mini, setMini] = useState(false);
  const [showRemainingTotal, setShowRemainingTotal] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(resume?.elapsedSec || 0);
  const [intensityPct, setIntensityPct] = useState(initialScale || 100);
  const [holdProgress, setHoldProgress] = useState(0);
  const holdTimerRef = useRef(null);
  const lastBeepRef = useRef(-1);
  const totalSec = useMemo(
    () => intervals.reduce((a, b) => a + b.durationSec, 0) || 1,
    [intervals],
  );

  const { currentIdx, currentBlock } = useMemo(() => stepAt(intervals, elapsedSec), [intervals, elapsedSec]);
  const parts = useMemo(() => partsOf(intervals), [intervals]);
  const last = parts.length - 1;
  const found = parts.findIndex((p) => elapsedSec < p.end);
  const at = found < 0 ? last : found;
  const partLeft = Math.max(0, parts[at].end - elapsedSec);
  const ftp = resume?.ftp ?? sessionFtp ?? profile.ftp;
  const targetWatts = targetPower(currentBlock, ftp, intensityPct);
  const end = useRideEnd(totalSec - elapsedSec);
  const ride = useRide({
    hw,
    workout,
    resume,
    profile: { ...profile, ftp },
    onFinish,
    showToast,
    elapsedSec,
    setElapsedSec,
    totalSec,
    targetWatts,
    intervals,
    intensityPct,
    feeling: resume ? resume.feeling : feeling,
  });
  const { isPlaying, fault, displayed: currentWatts } = ride;
  const [asking, setAsking] = useState(false);
  const asked = useRef(-Infinity);
  const currentHr = hw.state.hr,
    currentCadence = hw.state.rpm;
  const finishRef = useRef(ride.finish);
  finishRef.current = ride.finish;
  const issue = readiness(hw.state);
  // The main button then opens the sensors.
  const unpaired = !!issue && hw.state.route.mode !== "free" && !hw.state.devices.trainer;
  useEffect(() => {
    let lock,
      closed = false;
    async function wake() {
      if (document.visibilityState !== "visible") return;
      try {
        lock = await navigator.wakeLock?.request("screen");
        if (closed) lock?.release();
      } catch {}
    }
    wake();
    document.addEventListener("visibilitychange", wake);

    return () => {
      closed = true;
      lock?.release();
      clearInterval(holdTimerRef.current);

      document.removeEventListener("visibilitychange", wake);
    };
  }, []);

  // Android's notification and small window, for a rider who has another app on screen. They
  // offer to go on when the trainer is released, as it can't start before.
  useEffect(() => {
    if (!android || !(isPlaying || ride.hasPoints)) return;
    window.aero.rideStatus({
      running: isPlaying || ride.releasing,
      title: title(workout) + " • " + formatTime(totalSec - elapsedSec) + " left",
      text: asking ? ASK : isPlaying
        ? `${currentWatts ?? "–"} W • Target ${targetWatts} W • ${formatTime(partLeft)} ${parts[at].name || ""}`
        : fault || (ride.releasing ? "Releasing trainer…" : "Paused. Trainer released."),
    });
  }, [isPlaying, ride.releasing, elapsedSec, targetWatts, fault, asking]);
  useEffect(() => {
    if (!android) return;
    const press = ({ action }) => command.current(action);
    window.addEventListener("aero:act", press);
    return () => window.removeEventListener("aero:act", press);
  }, []);

  // Audio countdown beeps for final 3 seconds of each interval
  useEffect(() => {
    if (profile.audioCues === false || !isPlaying || partLeft < 1 || partLeft > 3) return;
    const id = at + ":" + elapsedSec;
    if (lastBeepRef.current === id) return;
    lastBeepRef.current = id;
    beep(partLeft,profile.cueVolume).catch(()=>showToast("Audio unavailable. Check the sound output."));
  }, [partLeft, at, elapsedSec, profile.audioCues, profile.cueVolume, isPlaying, showToast]);

  // In a ramp test, the next step is the one that a rider can't do any more.
  const rampOver = useMemo(() => endRamp(workout, intervals, elapsedSec), [workout, intervals, elapsedSec]);
  const handleSkipInterval = useCallback(() => {
    if (rampOver) {
      setIntervals(rampOver);
      showToast("Test done • Ride easy or hold End");
      return;
    }
    if (at === last) {
      showToast("Final interval • hold End to finish");
      return;
    }
    setElapsedSec(Math.min(totalSec - 1, parts[at].end));
  }, [rampOver, parts, at, last, totalSec, showToast]);

  const handleExtendInterval = () => setIntervals((prev) => addMinute(prev, elapsedSec));
  const canAdd = useMemo(() => !!addEffort(intervals, 0), [intervals]);

  // Quick settings need the whole window.
  useEffect(() => {
    if (ride.quick) setMini(false);
  }, [ride.quick]);
  // The last step of a ramp test ends with "Done", so that one stays in reach.
  const [bars, wakeBars] = useBars(isPlaying && !rampOver && !ride.quick);
  function dispatchAction(action) {
    wakeBars();
    if (action === "mini") {
      if (android) {
        window.aero.mini().catch((e) => showToast(e.message));
        return;
      }
      ride.close();
      setMini(!mini);
      return;
    }
    if (action === "settings") {
      if (ride.quick) ride.close();
      else ride.settings();
      return;
    }
    if (action === "pause") {
      ride.pause();
      return;
    }
    if (action === "resume") {
      ride.close();
      if (!isPlaying) ride.toggle();
      return;
    }
    if (ride.quick) return;
    if (action === "playPause") ride.toggle();
    if (action === "up" || action === "more")
      setIntensityPct((p) => Math.min(150, p + (action === "up" ? 5 : 1)));
    if (action === "down" || action === "less")
      setIntensityPct((p) => Math.max(50, p - (action === "down" ? 5 : 1)));
    if (action === "reset") setIntensityPct(100);
    if (action === "right") handleSkipInterval();
    if (action === "left") handleExtendInterval();
    if (action === "again") setIntervals((prev) => addEffort(prev, elapsedSec) ?? prev);
    if (action === "back") ride.settings();
    if (action === "previous") setElapsedSec(parts[Math.max(0, at - 1)].start);
  }
  const command = useRef(dispatchAction);
  command.current = dispatchAction;
  /** From a key or a controller, which are hit by accident too. */
  function press(action) {
    const pauses = isPlaying && !ride.quick && (action === "pause" || action === "playPause");
    const now = Date.now();
    if (!pauses || !pedaling(hw.state) || pressedAgain(asked.current, now)) {
      asked.current = -Infinity;
      setAsking(false);
      dispatchAction(action);
    } else if (now - asked.current >= AGAIN) {
      asked.current = now;
      setAsking(true);
      haptic();
    }
  }
  const pressed = useRef(press);
  pressed.current = press;
  useEffect(
    () =>
      window.aero?.listen((m) => {
        if (m.type === "ride") (m.now ? command : pressed).current(m.action);
      }),
    [],
  );
  useEffect(() => {
    if (!asking) return;
    const over = setTimeout(() => setAsking(false), AGAIN);
    return () => clearTimeout(over);
  }, [asking]);
  useEffect(() => {
    if (!isPlaying) setAsking(false);
  }, [isPlaying]);

  const startHoldEnd = () => {
    const start = Date.now();
    clearInterval(holdTimerRef.current);
    holdTimerRef.current = setInterval(() => {
      const pct = Math.min(100, ((Date.now() - start) / 1500) * 100);
      setHoldProgress(pct);
      if (pct >= 100) {
        clearInterval(holdTimerRef.current);
        haptic("confirm");
        finishRef.current();
      }
    }, 30);
  };
  const cancelHoldEnd = () => {
    clearInterval(holdTimerRef.current);
    setHoldProgress(0);
  };

  const diffW = currentWatts == null ? 0 : currentWatts - targetWatts;
  const diffPct = targetWatts > 0 ? Math.abs(diffW) / targetWatts : 0;
  const lockColor =
    currentWatts == null
      ? COLORS.lock.none
      : diffPct <= LOCKED
        ? COLORS.lock.on
        : diffPct <= 0.08
          ? COLORS.lock.near
          : COLORS.lock.off;
  const lockPos =
    currentWatts == null
      ? 50
      : Math.max(
          8,
          Math.min(92, 50 + (diffW / Math.max(30, targetWatts * 0.2)) * 40),
        );
  // The band ends where the number stops being green.
  const lockZone = Math.max(1, (targetWatts * LOCKED) / Math.max(30, targetWatts * 0.2) * 40);
  const lockText = (diffW >= 0 ? "+" : "−") + Math.abs(diffW) + " W";
  const activeZone = ZONES[currentBlock?.zone] || ZONES[4];
  // Android's back button never leaves a running ride. It opens the settings,
  // which offer to pause and to end it.
  useBack(android, () =>
    ride.isPlaying || ride.releasing || ride.hasPoints ? ride.settings() : ride.finish(),
  );
  const note = ride.releasing ? "Releasing trainer…" : fault || ride.autoHint || issue;
  // Before the start, the workout can be read until the rider pedals.
  const waiting = !isPlaying && !ride.ending && (ride.hasPoints || ride.moving) && {
    title: ride.hasPoints ? "Paused" : "Not started",
    note,
  };
  const prompt = waiting
    ? ""
    : note ||
      (notControlled(hw.state)
        ? NOT_CONTROLLED + ". Quick settings has ERG."
        : `FTP ${ftp} W • Peak ${Math.round((workout.peak * ftp * intensityPct) / 10000)} W`);
  const overlays = (
    <>
      {ride.quick && (
        <QuickSettings
          ride={ride}
          hw={hw}
          profile={profile}
          setProfile={setProfile}
          wide={wide}
          setWide={setWide}
        />
      )}
      {asking && !mini && (
        <div role="status" className="ride-ask">
          {ASK}
        </div>
      )}
      {hw.message && (
        <div role="status" className="fixed top-14 left-1/2 -translate-x-1/2 bg-[#111827] text-amber-200 rounded-full px-5 py-3 text-sm font-bold border border-amber-300/40 z-50">
          {hw.message}
        </div>
      )}
    </>
  );
  const Screen = android ? MobileRide : DeskRide;
  const shown = {
    ...{ workout, intervals, currentIdx, currentBlock, partLeft },
    part: { ...parts[at], at: at + 1, of: parts.length, next: parts[at + 1] },
    ...{ elapsedSec, totalSec, targetWatts, intensityPct, ftp, ride, hw, profile },
    watts: currentWatts,
    zone: activeZone,
    lock: { zone: lockZone, pos: lockPos, color: lockColor, diff: diffW, text: lockText },
    message: prompt,
    waiting,
    ask: asking && ASK,
    inRamp: !!rampOver,
    canAdd,
    unpaired: unpaired && !isPlaying,
    act: dispatchAction,
    remaining: showRemainingTotal,
    ends: workout.isRampTest ? "" : end, // The rider decides when a ramp ends
    onToggleTotal: () => setShowRemainingTotal((v) => !v),
  };
  return (
    <>
      <Screen
        {...shown}
        hold={{ progress: holdProgress, start: startHoldEnd, cancel: cancelHoldEnd }}
        wide={wide}
        bars={bars}
      />
      {mini && !ride.quick && <MiniRide {...shown} onClose={() => setMini(false)} />}
      {overlays}
    </>
  );
}
