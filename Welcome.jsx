// The setup on first start: the rider, their FTP, and which connections to use. The
// account comes first and Intervals.icu second, because they can fill in the rider.
// What the rider turns off here stays out of every screen. Settings can change it.
import React, { useEffect, useState } from "react";
import { useSignIn } from "./Account.jsx";
import { account as own, useAccount } from "./account.mjs";
import { useBack } from "./back.mjs";
import { CoachFields, coachPrivacy, IntervalsFields } from "./Connections.jsx";
import { ExperienceField, Field, Row, UnitsField, WeightField } from "./Menu.jsx";
import { SportIcon } from "./ActivityTotals.jsx";
import { CALLED, PaceField, SPORT_NAMES } from "./PlanFields.jsx";
import { paceText, shownPace } from "./sports.mjs";
import { guessFtp } from "./planner.mjs";
import { coaches } from "./Providers";
import Setup, { Points } from "./Setup.jsx";
import { ALL_PARTS, Hero } from "./space/Guide.jsx";

const SPORT_ICONS = { ride: ["indoor"], run: ["run"], tri: ["swim", "indoor", "run"] };

/** `newRider` is the profile that nobody has filled in. `trainer` is true when
 * a ramp test can start, and `onDone` hears whether to go on to one. With `onClose`,
 * another rider can take over. */
export default function Welcome({
  p,
  profile,
  newRider,
  setProfile,
  connect,
  syncing,
  importedFtp,
  workouts,
  trainer,
  onDone,
  onClose,
}) {
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState(false);
  const [linked, setLinked] = useState(""); // The key that works.
  const [known, setKnown] = useState(""); // The coach that a rider had before.
  const [problem, setProblem] = useState("");
  const [typed, setTyped] = useState({}); // What the rider filled in here.
  const account = useAccount();
  const sign = useSignIn();
  // The account knows the rider already. Decided once, so that no step comes or goes.
  const [met, setMet] = useState(false);
  const [playing, setPlaying] = useState(false); // It also knows whether the game is on.
  const key = p.data.intervals?.trim();
  const icu = !!key && (linked === key || p.shared === key);
  const inSpace = profile.useSpace === true;
  const coach = p.works || (p.ready && known === p.door);

  // A rider who updates Aero may have both already.
  useEffect(() => {
    if (!p.restored) return;
    setLinked(key || "");
    if (p.ready) setKnown(p.door);
  }, [p.restored]);
  /** `data` replaces the settings that are saved. */
  function go(next, data) {
    p.keep(data);
    setProblem("");
    setOpen(false);
    setStep(next);
  }
  function back() {
    if (open && step === 0 && sign.back) sign.back();
    else if (open) setOpen(false);
    else go(step - 1);
  }
  useBack(step > 0 || open, back);
  function use(name, on) {
    setProfile((old) => ({ ...old, [name]: on }));
    if (on) setOpen(true);
    else go(step + 1);
  }
  async function link() {
    setProblem("");
    const error = await connect();
    if (!error) p.keep();
    setLinked(error ? "" : key);
    setProblem(error);
  }

  // A placeholder must not look like something the rider said.
  const told = { ftp: profile.saved ? profile.ftp : importedFtp };
  for (const name of ["name", "weightKg", "maxHr", "restingHr"])
    told[name] = profile.saved || profile[name] !== newRider[name] ? profile[name] : null;
  const rider = {
    ...told,
    // Pounds without a choice would be read as kilograms.
    imperial: profile.imperial ?? /-(US|LR|MM)\b/.test(navigator.language),
    experience: profile.experience,
    sport: profile.sport ?? "ride",
    runPace: profile.runPace,
    ...typed,
  };
  // Who only runs has no use for an FTP. The easy rides start from an estimate.
  const runner = rider.sport === "run";
  const [pace, paceUnit] = shownPace("run", rider.runPace || 0, rider.imperial);
  const type = (name) => (value) => setTyped((old) => ({ ...old, [name]: value }));
  function keepRider() {
    const { ftp, ...about } = rider;
    about.name ||= CALLED[rider.sport];
    const given = Object.entries(about).filter(([, value]) => value != null);
    setProfile((old) => {
      const next = { ...old, ...Object.fromEntries(given) };
      return runner && !old.saved ? { ...next, ftp: guessFtp(next.weightKg, next.experience) } : next;
    });
    go(step + 1);
  }
  const guess = guessFtp(profile.weightKg, profile.experience);
  function keepFtp(test) {
    const ftp = rider.ftp ?? guess;
    setProfile((old) => ({ ...old, ftp, saved: !test }));
    go(step + 1);
  }

  const next = { label: "Continue", run: () => go(step + 1) };
  // What doesn't work yet must not look connected afterwards.
  const later = (data) => ({ label: "Later", run: () => go(step + 1, { ...p.data, ...data }) });
  const off = (name) => ({ label: "Turn off", run: () => use(name, false) });
  const view = [
    account.on
      ? {
          title: account.loaded ? "Signed in" : "Getting data",
          body: (
            <div className="menu-rows">
              <Row label={account.email} />
            </div>
          ),
          status: account.loaded
            ? account.busy
              ? "Syncing rides"
              : profile.saved
                ? "Rides, plan and profile synced"
                : "Sync on"
            : account.problem,
          main:
            account.problem && !account.loaded
              ? { label: "Try again", run: () => own.sync(), disabled: account.busy }
              : {
                  label: account.loaded ? "Continue" : "Syncing…",
                  disabled: !account.loaded,
                  run: () => {
                    setMet(!!profile.saved);
                    setPlaying(profile.useSpace != null);
                    go(step + 1);
                  },
                },
          other: account.problem && !account.loaded && { label: "Later", run: () => go(step + 1) },
        }
      : open
        ? {
            ...sign,
            body: <div className="menu-rows">{sign.body}</div>,
            other: { label: "Later", run: () => go(step + 1) },
          }
        : {
            title: "Aero account?",
            body: (
              <Points
                items={[
                  "Same rides, plan and profile on every device",
                  "One Intervals.icu login for all of them",
                ]}
              />
            ),
            main: { label: "Sign in or create", run: () => setOpen(true) },
            other: { label: "No thanks", run: () => go(step + 1) },
          },
    icu
      ? {
          title: "Intervals.icu is connected",
          main: next,
          other: off("useIntervals"),
        }
      : open
        ? {
            title: "Connect Intervals.icu",
            body: (
              <div className="menu-rows">
                <IntervalsFields p={p} />
              </div>
            ),
            status: problem,
            main: { label: syncing ? "Connecting…" : "Connect", run: link, disabled: !key || syncing },
            other: later({ intervals: "" }),
          }
        : {
            title: "Intervals.icu?",
            body: (
              <Points
                items={[
                  "Loads profile, fitness and sleep",
                  "Runs, swims and rides from a watch",
                  "Uploads rides",
                ]}
              />
            ),
            main: { label: "Connect it", run: () => use("useIntervals", true) },
            other: { label: "No thanks", run: () => use("useIntervals", false) },
          },
    !met && {
      title: "Which sport?",
      body: (
        <div className="menu-rows">
          {SPORT_NAMES.map(([id, name]) => (
            <button key={id} type="button" className="menu-row sport-row" aria-pressed={rider.sport === id} onClick={() => type("sport")(id)}>
              <span className="menu-text">
                <span className="menu-label">{name}</span>
              </span>
              {SPORT_ICONS[id].map((sport) => (
                <SportIcon key={sport} sport={sport} size={24} />
              ))}
            </button>
          ))}
        </div>
      ),
      main: next,
    },
    !met && {
      title: CALLED[rider.sport],
      body: (
        <div className="menu-rows">
          <UnitsField imperial={rider.imperial} onChange={type("imperial")} />
          <Field label="Name" type="text" live value={rider.name} onChange={type("name")} />
          <WeightField live imperial={rider.imperial} value={rider.weightKg} onChange={type("weightKg")} />
          {!runner && <ExperienceField value={rider.experience} onChange={type("experience")} />}
          {rider.sport !== "ride" && (
            <PaceField sport="run" label="Run pace" note="Optional: the best for 1 hour" value={rider.runPace} imperial={rider.imperial} onChange={type("runPace")} />
          )}
          <Field
            label="Max heart rate"
            note="Optional"
            unit="bpm"
            min={90}
            max={240}
            usual={185}
            live
            value={rider.maxHr}
            onChange={type("maxHr")}
          />
          <Field
            label="Resting heart rate"
            note="Optional"
            unit="bpm"
            min={25}
            max={160}
            usual={60}
            live
            value={rider.restingHr}
            onChange={type("restingHr")}
          />
        </div>
      ),
      status: rider.weightKg == null && "Weight needed",
      main: { label: "Continue", run: keepRider, disabled: rider.weightKg == null },
      other: rider.weightKg == null && { label: "Later", run: keepRider },
    },
    !met && !runner && {
      title: "FTP",
      body: (
        <div className="menu-rows">
          <Field
            label="FTP"
            note={rider.ftp && rider.ftp === importedFtp ? "From Intervals.icu" : "Functional threshold power: the most power for an hour"}
            unit="W"
            min={50}
            max={600}
            usual={200}
            live
            value={rider.ftp}
            onChange={type("ftp")}
          />
          {importedFtp && importedFtp !== rider.ftp && (
            <Row label={`Use ${importedFtp} W`} note="From Intervals.icu" onClick={() => type("ftp")(importedFtp)} />
          )}
        </div>
      ),
      main: { label: "Continue", run: () => keepFtp(false), disabled: rider.ftp == null },
      status: rider.ftp == null && `Don’t know it? Aero starts with ${guess} W, and a ramp test measures it.`,
      other: rider.ftp == null && { label: "I don’t know it", run: () => keepFtp(true) },
    },
    coach
      ? {
          title: "AI coach is ready",
          body: (
            <div className="menu-rows">
              <CoachFields p={p} />
            </div>
          ),
          status: coachPrivacy(p),
          main: next,
          other: off("useAi"),
        }
      : open
        ? {
            title: "Set up the AI coach",
            body: (
              <div className="menu-rows">
                <CoachFields p={p} brief />
              </div>
            ),
            status: p.result || coachPrivacy(p),
            main: {
              label: p.testing ? "Connecting…" : "Connect",
              run: p.test,
              disabled: p.testing || p.provider === "Local",
            },
            other: later({ provider: "Local" }),
          }
        : {
            title: "AI coach?",
            body: (
              <Points
                items={[
                  "Suggests a workout from a short note",
                  "Needs a Google, OpenAI or Anthropic key",
                ]}
              />
            ),
            main: { label: "Set it up", run: () => use("useAi", true) },
            other: { label: "No thanks", run: () => use("useAi", false) },
          },
    // The game explains itself after this.
    !playing && {
      title: inSpace ? "The game is on" : "Space game?",
      body: (
        <div className="sp-beside">
          <Hero ghost={ALL_PARTS} />
          <Points
            items={["Every workout builds and flies a ship", "Training stays the same"]}
          />
        </div>
      ),
      main: inSpace
        ? next
        : { label: "Turn it on", run: () => setProfile((old) => ({ ...old, useSpace: true })) },
      other: { ...off("useSpace"), ...(!inSpace && { label: "No thanks" }) },
    },
    !profile.saved && !runner
      ? {
          title: "Ramp test",
          body: (
            <Points
              items={[
                "Gets harder every minute",
                "Ends when it’s too hard",
                "About 20 min",
              ]}
            />
          ),
          status: `FTP until then: ${profile.ftp} W`,
          main: { label: trainer ? "Start ramp test" : "Connect a trainer", run: () => onDone(true) },
          other: { label: "Later", run: () => onDone(false) },
        }
      : {
          title: "All set",
          body: (
            <div className="menu-rows">
              {!runner && <Row label="FTP" value={profile.ftp + " W"} />}
              {runner && rider.runPace && <Row label="Run pace" value={`${paceText(pace)} ${paceUnit}`} />}
              <Row
                label="Intervals.icu"
                value={profile.useIntervals === false ? "Off" : icu ? "Connected" : "Not connected"}
              />
              <Row
                label="AI coach"
                value={profile.useAi === false ? "Off" : coach ? coaches[p.provider] : "Not set up"}
              />
              <Row label="Space game" value={inSpace ? "On" : "Off"} />
              <Row label="Aero account" value={account.on ? "On" : "Off"} />
              {!runner && <Row label="Workouts" value={workouts.toLocaleString()} />}
            </div>
          ),
          main: { label: "Let’s go", run: () => onDone(false) },
        },
  ].filter(Boolean);

  return (
    <Setup
      name="Set up Aero"
      head={step === 0 && !open ? "Welcome to Aero" : `Step ${step + 1} of ${view.length}`}
      page={step + "-" + open + (step ? "" : sign.title)}
      view={view[step]}
      onBack={step > 0 || open ? back : null}
      onClose={onClose}
    />
  );
}
