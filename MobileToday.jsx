// The Today screen of the Android app: the ride of today, then ways to change it. A
// planned ride gets the room. A suggestion only has it on a day without one.
import React, { useState } from "react";
import { ArrowRight, CalendarPlus, Check, Play, Shuffle } from "lucide-react";
import { Sheet } from "./AndroidShell";
import { inShort, nextDay, onDay, Shape, title } from "./Desk.jsx";
import { ftpReason } from "./ftp.mjs";
import { ZONES } from "./IntervalProfileChart";
import { SportIcon } from "./ActivityTotals.jsx";
import { canChange, CHOOSE, doneText, SessionRows, TodayRun } from "./Sessions.jsx";
import { isChecked } from "./sessions.mjs";
import { PowerChart } from "./PowerChart.jsx";
import { Group, Picks, Row } from "./Menu.jsx";
import { leastOf, MINUTES_TODAY, RUNS_TODAY } from "./offers.mjs";
import { COLORS } from "./space/colors.js";
import { UPDATE_HINT, workoutKcal } from "./training.mjs";

const times = [
  ["Any", "Any"],
  ["30m", "30"],
  ["45m", "45"],
  ["60m", "60"],
  ["90m", "90"],
];
const focuses = [
  ["any", "Any"],
  ["recovery", "Recovery"],
  ["endurance", "Endurance"],
  ["sweet", "Sweet spot"],
  ["threshold", "Threshold"],
  ["vo2", "VO2 max"],
];
const readiness = {
  GREEN: "Ready to train",
  YELLOW: "Take it easier today",
  RED: "Rest or ride easy",
};

function Workout({ ride, backup, ftp, mode, onSwap, onChange }) {
  const { workout, original, suggested, done, scale } = ride;
  const zone = ZONES[workout.zone];
  const kcal = workoutKcal(workout, ftp, scale);
  const facts = [
    [workout.durationMin, "min"],
    [kcal, "kcal"],
    !workout.isRampTest && [workout.level, "level"],
    scale !== 100 && [scale + "%", "power"],
  ].filter(Boolean);
  return (
    <section className="today-hero" style={{ borderColor: zone.color + "45", "--zone": zone.color }}>
      <p style={{ color: zone.color }}>
        {done && !ride.short && <Check size={16} strokeWidth={3} aria-hidden="true" />}
        {original ? "Chosen" : ride.kicker} • {workout.isRampTest ? "FTP test" : (workout.brief ?? zone.name)}
      </p>
      <h2>{title(workout)}</h2>
      <p className="hero-facts">
        {facts.map(([value, unit]) => (
          <span key={unit}>
            <b>{value}</b> {unit}
          </span>
        ))}
      </p>
      <PowerChart intervals={workout.intervals} ftp={ftp} scale={scale} height={160} className="hero-chart" />
      <div className="today-actions">
        <button type="button" className="today-start" onClick={ride.onStart}>
          <Play size={20} fill="currentColor" /> {done ? "Ride again" : `Start • ${mode}`}
        </button>
        {!suggested ? (
          <button type="button" className="round-button" aria-label="Change workout" onClick={onChange}>
            <Shuffle size={20} />
          </button>
        ) : (
          backup && (
            <button type="button" className="round-button" aria-label={"Swap for " + title(backup)} onClick={onSwap}>
              <Shuffle size={20} />
            </button>
          )
        )}
        {suggested && (
          <button type="button" className="round-button" aria-label="Schedule" onClick={ride.onSchedule}>
            <CalendarPlus size={20} />
          </button>
        )}
      </div>
    </section>
  );
}

/** The run of today, or the swim, in place of a ride */
function Run({ ride, sports }) {
  const { main } = ride;
  const { color } = ZONES[main.workout.zone];
  const [open, setOpen] = useState(false);
  const pick = (work) => () => {
    setOpen(false);
    work();
  };
  return (
    <section className="today-hero" style={{ borderColor: color + "45", "--zone": color }}>
      <p style={{ color }}>
        {isChecked(main) && <Check size={16} strokeWidth={3} aria-hidden="true" />}
        {[ride.mainKicker, doneText(main)].filter(Boolean).join(" • ")}
      </p>
      <h2 className="session-head">
        <SportIcon sport={main.sport} size={26} /> {main.workout.name}
      </h2>
      <TodayRun s={main} {...sports}>
        <button type="button" className="round-button" aria-label="Change workout" onClick={() => setOpen(true)}>
          <Shuffle size={20} />
        </button>
        {main.offered && (
          <button type="button" className="round-button" aria-label="Schedule" onClick={() => sports.onSchedule(main.workout)}>
            <CalendarPlus size={20} />
          </button>
        )}
      </TodayRun>
      {open && (
        <Sheet label="Change workout" onClose={() => setOpen(false)}>
          <div className="menu-rows">
            {(main.offered || canChange(main, sports.today)) && <Row label="Choose from Library" onClick={pick(() => ride.onSports(main.sport, main))} />}
            {!main.offered && canChange(main, sports.today) && (
              <>
                <Row label="Move to another day" onClick={pick(() => sports.onMove(main))} />
                <Row label="Skip today" tone="danger" onClick={pick(() => sports.sessions.remove(main.id))} />
              </>
            )}
            {!main.offered && sports.sessions.recordings(main).length > 0 && <Row label={CHOOSE} onClick={pick(() => sports.onPick(main))} />}
            {main.by && <Row label="Don’t count" onClick={pick(() => sports.sessions.notThis(main))} />}
            {!ride.workout && <Row label="Add a ride" onClick={pick(ride.onLibrary)} />}
          </div>
        </Sheet>
      )}
    </section>
  );
}

function RestDay({ kicker, event, ran, update, next, onPlan }) {
  return (
    <section className="today-hero today-rest">
      {kicker && <p>{kicker}</p>}
      <h2>{update ? UPDATE_HINT : event ? "Event day" : onPlan ? (ran ? "Done today" : "No plan") : "Rest day"}</h2>
      {next && (
        <>
          <p className="menu-note">
            Next: {nextDay(next.key)} • {next.name}
          </p>
          <Shape workout={next.workout} />
        </>
      )}
      {onPlan && (
        <div className="today-actions">
          <button type="button" className="today-start" onClick={onPlan}>
            <ArrowRight size={20} /> Make a plan
          </button>
        </div>
      )}
    </section>
  );
}

const about = (w, ftp) => `${inShort(w, ftp)} • Level ${w.level}`;

/** Another workout for today, or another day for this one. */
function ChangeSheet({ ride, ftp, onAlternatives, onClose }) {
  const { workout, original, planned } = ride;
  const pick = (work) => () => {
    onClose();
    work();
  };
  return (
    <Sheet label="Change workout" onClose={onClose}>
      <div className="menu-rows">
        {original && <Row workout={original} label={title(original)} note={`Planned • ${about(original, ftp)}`} onClick={pick(() => ride.onUse(original))} />}
        {ride.options().map(([note, w]) => (
          <Row key={w.id} workout={w} label={title(w)} note={`${note.replace(/\.$/, "")} • ${about(w, ftp)}`} onClick={pick(() => ride.onUse(w))} />
        ))}
        <Row label="Similar workouts" onClick={pick(() => onAlternatives(workout))} />
        <Row label="Choose from Library" onClick={pick(ride.onLibrary)} />
      </div>
      <div className="menu-rows">
        {planned ? (
          <>
            <Row label="Move to another day" onClick={pick(ride.onMove)} />
            <Row label="Skip today" tone="danger" onClick={pick(ride.onSkip)} />
          </>
        ) : (
          <Row label="Schedule" onClick={pick(ride.onSchedule)} />
        )}
      </div>
    </Sheet>
  );
}

export default function MobileToday({
  sports, // The runs and swims of today: { list, today, profile, sessions, onMove, onPick }
  ride,
  coach,
  matches,
  suggestion,
  backup,
  profile,
  mode,
  onSwap,
  onMatches,
  onAlternatives,
  onOverride,
  time,
  focus,
  onAdjust,
  load,
  light,
  hasPlan,
  onPlan,
  offerIntervals,
  onConnect,
  findFtp,
  onRampTest,
  onKeepFtp,
  away,
  onShowAway,
  onKeepAway,
  offUntil,
  onBack,
  change,
  onShowChange,
  onKeepPlan,
  newFtp,
  onNewFtp,
  onKeepOldFtp,
  offerGame,
  onGame,
}) {
  const ready = readiness[light.state];
  const color = COLORS.ready[light.state];
  // The numbers belong to Intervals.icu. Without it, `load` is false.
  const facts = !load ? [] : [
    ["Fitness", load.ctl],
    ["Fatigue", load.atl],
    ["Form", load.tsb > 0 ? "+" + load.tsb : load.tsb],
    ["Sleep", load.sleepHrs, " h"],
    ["HRV", load.hrv],
    ["Rest HR", load.rhr],
  ].filter(([, value]) => value !== "—");
  const { workout, suggested, rest, planned, hint, main } = ride;
  const runner = ride.sport === "run";
  const also = sports.list.filter((s) => s !== main);
  const [changing, setChanging] = useState(false);
  // A new kind has its own length, until the runner picks one. A short time has no long run.
  const pickRun = (next) => ride.onRunPick(({ kind, minutes }) => (next.kind ? { kind: next.kind } : { kind: next.minutes < leastOf(kind) ? "easy" : kind, minutes: next.minutes ?? minutes }));

  return (
    <div className="menus menus-wide">
      <div className="menus">
        {findFtp && (
          <div className="menu-rows">
            <Row label="FTP" note={`${profile.ftp} W, estimated`} />
            <div className="menu-row">
              <button type="button" className="menu-action" onClick={onRampTest}>
                Ramp test
              </button>
              <button type="button" className="menu-action" onClick={onKeepFtp}>
                Keep {profile.ftp} W
              </button>
            </div>
          </div>
        )}
        {away && (
          <div className="menu-rows">
            <Row label="Adjust plan after the break?" note={away} />
            <div className="menu-row">
              <button type="button" className="menu-action" onClick={onShowAway}>
                Show
              </button>
              <button type="button" className="menu-action" onClick={onKeepAway}>
                Keep as is
              </button>
            </div>
          </div>
        )}
        {offUntil && (
          <div className="menu-rows">
            <Row label="Plan paused" note={`Until ${offUntil}`}>
              <button type="button" className="menu-action" onClick={onBack}>
                Resume
              </button>
            </Row>
          </div>
        )}
        {change && (
          <div className="menu-rows">
            <Row label={change.ask} note={change.note} />
            <div className="menu-row">
              <button type="button" className="menu-action" onClick={onShowChange}>
                Show
              </button>
              <button type="button" className="menu-action" onClick={onKeepPlan}>
                Keep as is
              </button>
            </div>
          </div>
        )}
        {newFtp && (
          <div className="menu-rows">
            <Row label={`${newFtp.up ? "Raise" : "Lower"} FTP?`} note={ftpReason(newFtp)} />
            <div className="menu-row">
              <button type="button" className="menu-action" onClick={onNewFtp}>
                Use {newFtp.ftp} W
              </button>
              <button type="button" className="menu-action" onClick={onKeepOldFtp}>
                Keep {profile.ftp} W
              </button>
            </div>
          </div>
        )}
        {main && <Run ride={ride} sports={sports} />}
        {workout ? (
          <Workout
            ride={ride}
            backup={backup}
            ftp={profile.ftp}
            mode={mode}
            onSwap={onSwap}
            onChange={() => setChanging(true)}
          />
        ) : main ? null : rest ? (
          <RestDay kicker={ride.kicker} event={ride.event} ran={ride.ran} update={ride.update} next={ride.next} onPlan={ride.noPlan && onPlan} />
        ) : (
          <p className="menu-status">No workout fits</p>
        )}
        {also.length > 0 && (
          <Group title={workout || main ? "Also today" : "Today"}>
            <SessionRows {...sports} list={also} />
          </Group>
        )}
        {planned && hint && (
          <div className="menu-rows">
            <Row label={hint.label} note={hint.text} onClick={hint.run} />
          </div>
        )}
        {offerGame && (
          <div className="menu-rows">
            <Row label="Space game" note="Every workout builds and flies a ship" />
            <div className="menu-row">
              <button type="button" className="menu-action" onClick={() => onGame(true)}>
                Turn on
              </button>
              <button type="button" className="menu-action" onClick={() => onGame(false)}>
                No thanks
              </button>
            </div>
          </div>
        )}
      </div>
      {changing && workout && (
        <ChangeSheet ride={ride} ftp={profile.ftp} onAlternatives={onAlternatives} onClose={() => setChanging(false)} />
      )}

      <div className="menus">
        {runner ? (!main || main.offered) && (
          <Group>
            {main && (
              <>
                <Picks label="Minutes" columns={5} options={MINUTES_TODAY.map((n) => [n, n])} on={(n) => n === ride.runPick.minutes} onPick={(minutes) => pickRun({ minutes })} />
                <Picks label="Run" options={RUNS_TODAY} on={(kind) => kind === ride.runPick.kind} onPick={(kind) => pickRun({ kind })} />
              </>
            )}
            {!main && <Row label="Add a run" onClick={() => ride.onSports("run")} />}
            <Row label="Add a ride" onClick={ride.onLibrary} />
          </Group>
        ) : (
        <Group title={suggested || (!rest && !workout) ? undefined : "Something else"}>
          <Picks label="Minutes" columns={5} options={times} on={(id) => id === time} onPick={(id) => onAdjust("time", id)} />
          <Picks
            label="Focus"
            options={focuses}
            on={(id) => id === (coach.recovery ? "recovery" : focus)}
            onPick={(id) => onAdjust("focus", id)}
          />
          {!suggested && suggestion && suggestion.id !== workout?.id && (
            <Row workout={suggestion} label={title(suggestion)} note={about(suggestion, profile.ftp)} onClick={() => ride.onUse(suggestion)} />
          )}
          <Row
            label={matches + (matches === 1 ? " match" : " matches")}
            note={coach.summary}
            onClick={onMatches}
          />
          {suggested && <Row label="Similar workouts" onClick={() => onAlternatives(workout)} />}
          {ride.sport === "tri" && <Row label="Add a run or a swim" onClick={() => ride.onSports("run")} />}
          {coach.reason && (
            <Row
              label={coach.recovery ? "Easier ride suggested" : "Suggestion ignored"}
              value={coach.recovery ? "Ignore" : "Undo"}
              onClick={onOverride}
            />
          )}
        </Group>
        )}
        {(load || offerIntervals || !ride.noPlan) && (
        <Group title={load ? "Readiness" : undefined}>
          {load && !(planned && hint) && (
            <Row label={ready} note={light.brief}>
              <i className="zone-dot" style={{ background: color }} />
            </Row>
          )}
          {facts.length > 0 && (
            <dl className="ride-facts">
              {facts.map(([name, value, unit]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    {value}
                    {unit}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {offerIntervals && (
            <Row label="Connect Intervals.icu" note={ride.sport === "ride" ? "Fitness, sleep and HRV" : "Runs from a watch, fitness and sleep"} onClick={onConnect} />
          )}
          {!ride.noPlan && <Row label={hasPlan ? "Plan" : "Make a plan"} onClick={onPlan} />}
        </Group>
        )}
      </div>
    </div>
  );
}
