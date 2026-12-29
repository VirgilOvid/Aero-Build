// The Today screen of the Android app: the ride of today, then ways to change it. A
// planned ride gets the room. A suggestion only has it on a day without one.
import React, { useState } from "react";
import { CalendarPlus, Check, Play, Shuffle } from "lucide-react";
import { Sheet } from "./AndroidShell";
import { inShort, nextDay, onDay, Shape, title } from "./Desk.jsx";
import { ftpReason } from "./ftp.mjs";
import { ZONES } from "./IntervalProfileChart";
import { SessionRows } from "./Sessions.jsx";
import { PowerChart } from "./PowerChart.jsx";
import { Group, Picks, Row } from "./Menu.jsx";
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

function RestDay({ kicker, event, update, next, other }) {
  return (
    <section className="today-hero today-rest">
      {kicker && <p>{kicker}</p>}
      <h2>{update ? UPDATE_HINT : event ? "Event day" : other ? "No ride" : "Rest day"}</h2>
      {next && (
        <>
          <p className="menu-note">
            Next: {nextDay(next.key)} • {title(next.workout)}
          </p>
          <Shape workout={next.workout} />
        </>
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
  sports, // The runs and swims of today: { list, today, profile, sessions, onMove }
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
  const { workout, suggested, rest, planned, hint } = ride;
  const [changing, setChanging] = useState(false);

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
        {workout ? (
          <Workout
            ride={ride}
            backup={backup}
            ftp={profile.ftp}
            mode={mode}
            onSwap={onSwap}
            onChange={() => setChanging(true)}
          />
        ) : rest ? (
          <RestDay kicker={ride.kicker} event={ride.event} update={ride.update} next={ride.next} other={sports.list.length > 0} />
        ) : (
          <p className="menu-status">No workout fits</p>
        )}
        {sports.list.length > 0 && (
          <Group title={workout ? "Also today" : "Today"}>
            <SessionRows {...sports} />
          </Group>
        )}
        {planned && hint && (
          <div className="menu-rows">
            <Row label={hint.label} note={hint.text} onClick={hint.run} />
          </div>
        )}
      </div>
      {changing && workout && (
        <ChangeSheet ride={ride} ftp={profile.ftp} onAlternatives={onAlternatives} onClose={() => setChanging(false)} />
      )}

      <div className="menus">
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
          {coach.reason && (
            <Row
              label={coach.recovery ? "Easier ride suggested" : "Suggestion ignored"}
              value={coach.recovery ? "Ignore" : "Undo"}
              onClick={onOverride}
            />
          )}
        </Group>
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
            <Row label="Connect Intervals.icu" note="Fitness, sleep and HRV" onClick={onConnect} />
          )}
          <Row label={hasPlan ? "Plan" : "Make a plan"} onClick={onPlan} />
        </Group>
      </div>
    </div>
  );
}
