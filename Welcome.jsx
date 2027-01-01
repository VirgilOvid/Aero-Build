// The setup on first start: the sport, its numbers, the account, and on to a plan. Who has an
// account signs in on the first page, and is asked nothing that the account knows. The AI coach
// is in the settings, and Today offers the space game after the first workout.
import React, { useEffect, useState } from "react";
import { useSignIn } from "./Account.jsx";
import { account as own, useAccount } from "./account.mjs";
import { useBack } from "./back.mjs";
import { IntervalsFields } from "./Connections.jsx";
import { ExperienceField, Field, Row, UnitsField, WeightField } from "./Menu.jsx";
import { SportIcon } from "./ActivityTotals.jsx";
import { CALLED, RaceFields, runText, SPORT_NAMES } from "./PlanFields.jsx";
import { guessFtp } from "./planner.mjs";
import Setup, { Points } from "./Setup.jsx";

const SPORT_ICONS = { ride: ["indoor"], run: ["run"], tri: ["swim", "indoor", "run"] };
const PLANS = {
  ride: ["For an event, or to get fitter", "Each ride on its day"],
  run: ["For a race, from 5K to marathon", "Each run on its day"],
  tri: ["For a race, from sprint to full", "Each swim, ride and run on its day"],
};

/** `newRider` is the profile that nobody has filled in. `onDone` hears whether to go on to a
 * plan. With `onClose`, another rider can take over. */
export default function Welcome({ p, profile, newRider, setProfile, connect, syncing, importedFtp, onDone, onClose }) {
  const [at, setAt] = useState("sport"); // or "rider", "account", "end"
  const [open, setOpen] = useState(""); // A page on top: "account" or "intervals"
  const [linked, setLinked] = useState(""); // The key that works.
  const [problem, setProblem] = useState("");
  const [typed, setTyped] = useState({}); // What the rider filled in here.
  const account = useAccount();
  const sign = useSignIn();
  const [signed, setSigned] = useState(false); // And has seen it.
  const signing = open === "account" || (account.on && !signed);
  // The account knows the rider already. Decided once, so that no step comes or goes.
  const [met, setMet] = useState(false);
  const key = p.data.intervals?.trim();
  const icu = !!key && (linked === key || p.shared === key);

  // A rider who updates Aero may have it already.
  useEffect(() => {
    if (p.restored) setLinked(key || "");
  }, [p.restored]);

  useEffect(() => {
    if (p.icu.joined) void link();
  }, [p.icu.joined]);

  const steps = met ? ["end"] : ["sport", "rider", !account.on && "account", "end"].filter(Boolean);
  const step = steps.indexOf(at);
  /** `data` replaces the settings that are saved. */
  function go(next, data) {
    p.keep(data);
    setProblem("");
    setOpen("");
    setAt(next);
  }
  const on = () => go(steps[step + 1]);
  function back() {
    if (signing && sign.back && !account.on) sign.back();
    else if (open) setOpen("");
    else go(steps[step - 1]);
  }
  const hasBack = open ? !(signing && account.on) : !signing && step > 0;
  useBack(hasBack, back);
  function signIn(way) {
    sign.choose(way);
    setOpen("account");
  }
  function isSigned() {
    setSigned(true);
    // Who runs has no FTP, and may be known all the same.
    const known = !!(profile.saved || profile.sport);
    setMet(known);
    go(known ? "end" : at === "account" ? "end" : at);
  }
  async function link() {
    setProblem("");
    const error = await connect();
    if (!error) {
      p.keep();
      setOpen("");
    }
    setLinked(error ? "" : key);
    setProblem(error);
  }

  // A placeholder must not look like something the rider said.
  const told = { ftp: profile.saved ? profile.ftp : importedFtp };
  for (const name of ["name", "weightKg"])
    told[name] = profile.saved || profile[name] !== newRider[name] ? profile[name] : null;
  const rider = {
    ...told,
    // Pounds without a choice would be read as kilograms.
    imperial: profile.imperial ?? /-(US|LR|MM)\b/.test(navigator.language),
    experience: profile.experience,
    sport: profile.sport ?? "ride",
    runPace: profile.runPace,
    runRace: profile.runRace,
    ...typed,
  };
  // Who only runs has no use for an FTP. The easy rides start from an estimate.
  const runner = rider.sport === "run";
  const type = (name) => (value) => setTyped((old) => ({ ...old, [name]: value }));
  // Too low is only a bit easy. Too high ends a ride.
  const guess = guessFtp(rider.weightKg ?? profile.weightKg, rider.experience ?? "beginner");
  function keepRider() {
    const { ftp, ...about } = rider;
    about.name ||= CALLED[rider.sport];
    const given = Object.entries(about).filter(([, value]) => value != null);
    setProfile((old) => ({
      ...old,
      ...Object.fromEntries(given),
      ...(!runner && ftp ? { ftp, saved: true } : !old.saved && { ftp: guess }),
    }));
    on();
  }
  const missing = runner
    ? ""
    : rider.weightKg == null
      ? "Weight needed"
      : rider.ftp == null && !rider.experience && "FTP or experience needed";

  const view = signing
    ? account.on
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
              : { label: account.loaded ? "Continue" : "Syncing…", disabled: !account.loaded, run: isSigned },
          other: account.problem && !account.loaded && { label: "Later", run: isSigned },
        }
      : {
          ...sign,
          body: <div className="menu-rows">{sign.body}</div>,
          other: { label: "Later", run: () => (at === "account" ? on() : setOpen("")) },
        }
    : open === "intervals"
      ? {
          title: "Connect Intervals.icu",
          body: (
            <div className="menu-rows">
              <IntervalsFields p={p} />
            </div>
          ),
          status: problem,
          main: { label: syncing ? "Connecting…" : "Connect", run: link, disabled: !key || syncing },
          // What doesn't work yet must not look connected afterwards.
          other: { label: "Later", run: () => go(at, { ...p.data, intervals: "" }) },
        }
      : {
          sport: {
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
            status: "Aero isn’t a medical device. With a health problem, ask a doctor first.",
            main: { label: "Continue", run: on },
            other: !account.on && { label: "I have an account", run: () => signIn("in") },
          },
          rider: {
            title: CALLED[rider.sport],
            body: (
              <div className="menu-rows">
                {icu ? (
                  <Row label="Intervals.icu" value="Connected" />
                ) : (
                  <Row
                    label={p.icu.joining ? "Waiting for the browser…" : syncing ? "Connecting…" : "Connect Intervals.icu"}
                    note={(p.icu.on && problem) || (rider.sport === "run" ? "Runs from Garmin and other watches" : "Past workouts, and the numbers below")}
                    value={p.icu.joining ? "Cancel" : undefined}
                    disabled={syncing}
                    onClick={p.icu.joining ? p.icu.cancel : p.icu.on ? p.icu.signIn : () => setOpen("intervals")}
                  />
                )}
                <UnitsField imperial={rider.imperial} onChange={type("imperial")} />
                {!runner && <WeightField live imperial={rider.imperial} value={rider.weightKg} onChange={type("weightKg")} />}
                {!runner && (
                  <Field
                    label="FTP"
                    note={rider.ftp && rider.ftp === importedFtp ? "From Intervals.icu" : "Most power for an hour. Optional"}
                    unit="W"
                    min={50}
                    max={600}
                    usual={200}
                    live
                    value={rider.ftp}
                    onChange={type("ftp")}
                  />
                )}
                {!runner && importedFtp && importedFtp !== rider.ftp && (
                  <Row label={`Use ${importedFtp} W`} note="From Intervals.icu" onClick={() => type("ftp")(importedFtp)} />
                )}
                {!runner && <ExperienceField value={rider.experience ?? ""} onChange={type("experience")} />}
                {rider.sport !== "ride" && (
                  <RaceFields {...rider} note="Optional" onChange={(race) => setTyped((old) => ({ ...old, ...race }))} />
                )}
              </div>
            ),
            status: missing || (!runner && rider.ftp == null && `FTP until a ramp test: ${guess} W`),
            main: { label: "Continue", run: keepRider, disabled: !!missing },
            other: missing && { label: "Later", run: keepRider },
          },
          account: {
            title: "Aero account?",
            body: <Points items={["Same plan, workouts and profile on every device", "One Intervals.icu login for all of them"]} />,
            main: { label: "Create account", run: () => signIn("new") },
            other: { label: "No thanks", run: on },
          },
          end: met
            ? {
                title: "All set",
                body: (
                  <div className="menu-rows">
                    {runner ? rider.runPace && <Row label="Run" value={runText(rider)} /> : <Row label="FTP" value={profile.ftp + " W"} />}
                    <Row label="Intervals.icu" value={icu ? "Connected" : "Not connected"} />
                    <Row label="Space game" value={profile.useSpace === true ? "On" : "Off"} />
                  </div>
                ),
                main: { label: "Let’s go", run: () => onDone(false) },
              }
            : {
                title: "Make a plan?",
                body: <Points items={PLANS[rider.sport]} />,
                main: { label: "Make a plan", run: () => onDone(true) },
                other: { label: "Not now", run: () => onDone(false) },
              },
        }[at];

  return (
    <Setup
      name="Set up Aero"
      head={step === 0 && !open ? "Welcome to Aero" : `Step ${step + 1} of ${steps.length}`}
      page={at + "-" + open + (signing ? sign.title : "")}
      view={view}
      onBack={hasBack ? back : null}
      onClose={onClose}
    />
  );
}
