// The settings of a training plan, for its setup in both builds. Keep the wording short.
import React from "react";
import {
  Choice,
  DateRow,
  Days,
  ExperienceField,
  Field,
  Group,
  Row,
  Segments,
  Slide,
  Switch,
} from "./Menu.jsx";
import { shortDate as dayOf } from "./Chart.jsx";
import { DAY_NAMES, DISCIPLINES } from "./planner.mjs";
import { RACES, raceTime, readRace, timeText } from "./paces.mjs";
import { paceText, runPaces, shownPace } from "./sports.mjs";
import { dayKey } from "./training.mjs";
import { timeOf } from "./totals.mjs";
import { CROSS, sportOfGoal } from "./volume.mjs";

/** With what the weeks are for, on the bike and in a plan for a run */
export const PHASES = [
  ["Base", "base", "#1c67e3", "Endurance", "Easy runs, speed"],
  ["Build", "build", "#fa8c87", "Harder intervals", "Harder runs"],
  ["Specialty", "specialty", "#f64137", "Event practice", "Race pace"],
  ["Taper", "taper", "#b9b9bb", "Less training", "Less running"],
];
/** What an athlete is called, also without a name */
export const CALLED = { ride: "Rider", run: "Runner", tri: "Athlete" };
export const SPORT_NAMES = [
  ["ride", "Cycling"],
  ["run", "Running"],
  ["tri", "Triathlon"],
];
export const SportField = ({ value, onChange }) => (
  <Choice label="Sport" value={value ?? "ride"} options={SPORT_NAMES} onChange={onChange} />
);
/** The goals of each sport. Cycling has some groups of them. */
const goals = { ride: {}, run: [], tri: [] };
for (const { id, group, name } of DISCIPLINES) {
  const [sport, row] = [sportOfGoal(id), [id, name.replace(/ \(.*\)/, "")]];
  if (sport === "ride") (goals.ride[group] ??= []).push(row);
  else goals[sport].push(row);
}
const bases = [
  ["general", "Mixed"],
  ["traditional", "Steady"],
  ["polarized", "Polarized"],
];
const baseNotes = {
  general: "Easy and medium rides",
  traditional: "Long, easy rides",
  polarized: "Easy rides, a few very hard",
};
const fromMonday = (days) => [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));

/** With the year if it isn't this one. */
export const shortDate = (date) => dayOf(date, dayKey());
export const span = (minutes) =>
  minutes < 60
    ? minutes + " min"
    : Math.floor(minutes / 60) + " h" + (minutes % 60 ? " " + String(minutes % 60).padStart(2, "0") : "");
/** The time of a ride or a run */
export const timeSpan = (seconds) => (seconds < 60 ? timeOf(seconds).join(" ") : span(Math.round(seconds / 60)));
/** The time of a week, which the long rides can still build up to. */
export const weekTime = ({ shape, growth, sports }) => {
  const most = sports ? Math.round(sports.most / 15) * 15 : Math.round(shape.weeklyHours * 60);
  return `${growth.minutes < most ? "Up to " : ""}${span(most)} a week`;
};
/** The same for a runner, whose rides are next to it */
export const runWeek = ({ sports: { weeks } }) => {
  const most = Math.round(Math.max(...weeks.map((w) => w.run)) / 15) * 15;
  const ride = Math.min(...weeks.map((w) => w.ride)); // An easy week has a bit more.
  return [`${weeks[0].run < most ? "Up to " : ""}${span(most)} running a week`, ride > 0 && span(Math.round(ride)) + " riding"].filter(Boolean).join(" • ");
};
export const dayNames = (days) => fromMonday(days).map((day) => DAY_NAMES[day]).join(", ");
export const weekLabel = (week) => (week.weekRole === "Deload" ? "Easy week" : week.phase);

/** `all` has the settings that a new plan doesn't ask for. */
export function GoalFields({ plan, all }) {
  return (
    <>
      <Segments label="Sport" value={plan.sport} options={SPORT_NAMES} onChange={plan.setSport} />
      <Choice label="Goal" value={plan.disciplineId} options={goals[plan.sport]} onChange={plan.setDisciplineId} />
      <Segments
        label="Plan for"
        value={plan.lengthMode}
        options={[
          ["weeks", "Weeks"],
          ["event", "Event date"],
        ]}
        onChange={plan.setLengthMode}
      />
      {plan.lengthMode === "weeks" ? (
        <Slide
          label="Length"
          text={plan.totalWeeks + " weeks"}
          value={plan.totalWeeks}
          min={plan.minWeeks}
          max={28}
          step={1}
          onChange={plan.setTotalWeeks}
        />
      ) : (
        <DateRow
          label="Event date"
          value={plan.eventDate}
          min={plan.minEvent}
          max={plan.maxEvent}
          onChange={plan.setEventDate}
        />
      )}
      <DateRow label="Start" value={plan.startDate} onChange={plan.setStartDate} />
      {all && plan.sport !== "run" && (
        <Choice
          label="Base training"
          note={baseNotes[plan.baseStyle]}
          value={plan.baseStyle}
          options={bases}
          onChange={plan.setBaseStyle}
        />
      )}
    </>
  );
}

/** The most time of a sport in a week. The first weeks have less. */
const SportTime = ({ label, hours, days, most, onChange }) =>
  days.length > 0 && (
    <Slide
      label={label}
      text={"Up to " + span(Math.round(hours * 60)) + " a week"}
      value={hours}
      min={Math.min(most, Math.max(0.5, Math.ceil((days.length / 3) * 4) / 4))}
      max={most}
      step={0.25}
      onChange={onChange}
    />
  );
/** Without Intervals.icu, the athlete says how much it is now. "" is no answer yet. */
const SportNow = ({ label, hours, onChange }) => {
  if (hours === null) return null;
  const all = [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 10];
  const options = [...new Set([...all, +hours])].sort((a, b) => a - b).map((n) => [n, n ? span(n * 60) + " a week" : "None"]);
  return <Choice label={label} value={hours} options={hours === "" ? [["", "Choose"], ...options] : options} onChange={(n) => n !== "" && onChange(+n)} />;
};
const RunNow = ({ plan }) => <SportNow label="Runs now" hours={plan.runNow} onChange={plan.setRunNow} />;
const RunTime = ({ plan }) => (
  <SportTime label="Run time" hours={plan.runHours} days={plan.runDays} most={plan.mostRun} onChange={plan.setRunHours} />
);
const SwimFields = ({ plan }) => (
  <>
    <Days label="Swim on" names={DAY_NAMES} value={plan.swimDays} onToggle={plan.toggleSwim} />
    {plan.swimDays.length > 0 && <SportNow label="Swims now" hours={plan.swimNow} onChange={plan.setSwimNow} />}
    <SportTime label="Swim time" hours={plan.swimHours} days={plan.swimDays} most={plan.mostSwim} onChange={plan.setSwimHours} />
  </>
);
const Warning = ({ plan }) =>
  plan.warning ? (
    <p role="status" className="plan-warning">
      {plan.warning}
    </p>
  ) : null;

/** The days to run and to swim next to the rides */
export function SportFields({ plan }) {
  if (!plan.sports) return <Row label="Add runs or swims" onClick={plan.askSports} />;
  return (
    <>
      <Days label="Run on" names={DAY_NAMES} value={plan.runDays} onToggle={plan.toggleRun} />
      {plan.runDays.length > 0 && <RunNow plan={plan} />}
      <RunTime plan={plan} />
      <SwimFields plan={plan} />
    </>
  );
}

/** The days of a plan for a race */
export function RunFields({ plan }) {
  const long = plan.preview.sports?.longRun;
  return (
    <>
      <RunNow plan={plan} />
      <Days label="Run on" names={DAY_NAMES} value={plan.runDays} onToggle={plan.toggleRun} />
      {long != null && !plan.daysError && (
        <Choice
          label="Long run"
          value={long}
          options={fromMonday(plan.preview.sports.run).map((day) => [day, DAY_NAMES[day]])}
          onChange={(day) => plan.setLongRunDay(+day)}
        />
      )}
      <RunTime plan={plan} />
      <Warning plan={plan} />
    </>
  );
}

/** What a runner does next to the runs, also on the same days: easy rides, and swims */
export function CrossFields({ plan }) {
  return (
    <>
      <Days label="Ride on" names={DAY_NAMES} value={plan.days} onToggle={plan.toggleDay} />
      <DayTimes plan={plan} days={plan.days} max={CROSS.most} />
      <SwimFields plan={plan} />
    </>
  );
}

const DayTimes = ({ plan, days, max }) =>
  fromMonday(days).map((day) => (
    <Slide
      key={day}
      label={DAY_NAMES[day]}
      text={span(Math.min(max, plan.limits[day]))}
      value={Math.min(max, plan.limits[day])}
      min={30}
      max={max}
      step={15}
      onChange={(minutes) => plan.setLimit(day, minutes)}
    />
  ));

/** A time as "4:45". `read` gives what the typed text means, or null. */
function TimeField({ read, onChange, ...rest }) {
  const [typed, setTyped] = React.useState(0); // Then it shows the time as it is kept.
  return (
    <Field
      key={typed}
      type="text"
      onChange={(text) => {
        const found = read(text);
        if (found) onChange(found);
        setTyped(typed + 1);
      }}
      {...rest}
    />
  );
}

/** The best pace for 1500 m, in the units of the athlete. Saved in seconds for 100 m. */
function SwimField({ value, imperial, onChange }) {
  const [by, unit] = shownPace("swim", 1, imperial);
  return (
    <TimeField
      label="Swim pace"
      note="Best for 1500 m"
      unit={unit}
      value={value ? paceText(value * by) : ""}
      read={(text) => {
        const [, min, sec] = /^(\d{1,2})[:.,](\d\d)$/.exec(text) ?? [];
        const seconds = Math.round((min * 60 + +sec) / by);
        return seconds >= 40 && seconds <= 400 && seconds;
      }}
      onChange={onChange}
    />
  );
}

/** A race and its time, and the paces that follow from it. For another race, or with a pace
 * from Intervals.icu, it shows the time that fits. */
export function RaceFields({ runPace, runRace, imperial, note, onChange }) {
  const [race, setRace] = React.useState(runRace ?? "5k");
  return (
    <>
      <Segments label="Race" value={race} options={Object.entries(RACES).map(([id, [name]]) => [id, name])} onChange={setRace} />
      <TimeField
        key={race}
        label="Race time"
        note={runPace && race !== runRace ? "Estimated" : note}
        value={runPace ? timeText(raceTime(race, runPace)) : ""}
        read={(text) => readRace(race, text)}
        onChange={(pace) => onChange({ runPace: pace, runRace: race })}
      />
      {runPace && (
        <div className="menu-row run-paces">
          {runPaces({ runPace, imperial }).map(([name, pace], i, all) => (
            <span key={name}>
              <span className="menu-note">{name}</span>
              <span>
                <b>{pace}</b>
                {i === all.length - 1 && <span className="menu-unit"> {shownPace("run", 1, imperial)[1]}</span>}
              </span>
            </span>
          ))}
        </div>
      )}
    </>
  );
}
/** In the profile, for who runs or swims */
export const PaceFields = ({ profile: { sport, runPace, runRace, swimPace, imperial }, onChange }) => (
  <>
    {(sport === "run" || sport === "tri" || runRace) && <RaceFields runPace={runPace} runRace={runRace} imperial={imperial} onChange={onChange} />}
    {sport === "tri" && <SwimField value={swimPace} imperial={imperial} onChange={(swimPace) => onChange({ swimPace })} />}
  </>
);
/** As a runner says it: the race if there is one, or the pace at threshold */
export const runText = ({ runPace, runRace, imperial }) => {
  const [seconds, unit] = shownPace("run", runPace, imperial);
  return runRace ? `${RACES[runRace][0]} ${timeText(raceTime(runRace, runPace))}` : `${paceText(seconds)} ${unit}`;
};

/** The days to ride, with a length for each or the time of a week. */
export function DayFields({ plan }) {
  const byWeek = plan.timeMode === "week";
  return (
    <>
      <Segments
        label="Set time per"
        value={plan.timeMode}
        options={[
          ["days", "Day"],
          ["week", "Week"],
        ]}
        onChange={plan.setTimeMode}
      />
      <Days label="Ride on" names={DAY_NAMES} value={plan.days} onToggle={plan.toggleDay} />
      {byWeek && plan.days.length > 0 && (
        <>
          <Slide
            label="Time per week"
            text={span(plan.weeklyHours * 60)}
            value={plan.weeklyHours}
            min={plan.minHours}
            max={plan.maxHours}
            step={0.5}
            onChange={plan.setWeeklyHours}
          />
          <Days label="Long rides on" names={DAY_NAMES} value={plan.longDays} only={plan.days} onToggle={plan.toggleLong} />
        </>
      )}
      {!byWeek && <DayTimes plan={plan} days={plan.days} max={240} />}
      <Warning plan={plan} />
    </>
  );
}

export function FitnessFields({ plan, profile, importedFtp }) {
  // Next to the runs of a race, all rides are easy, and there are no tests.
  const runner = plan.sport === "run";
  const rides = !runner || plan.days.length > 0;
  // One hard run less, and more easy weeks
  const spare = runner ? plan.mastersMode || plan.preview.sports?.hardRuns.length > 1 : plan.experience !== "beginner";
  return (
    <>
      {plan.runDays.length > 0 && (
        <RaceFields runPace={plan.runPace} runRace={plan.runRace} imperial={profile.imperial} onChange={plan.setRun} />
      )}
      {plan.swimDays.length > 0 && (
        <SwimField value={plan.swimPace} imperial={profile.imperial} onChange={plan.setSwimPace} />
      )}
      {rides && (
        <Field
          label="FTP"
          note={plan.ftp !== profile.ftp && "Now " + profile.ftp + " W"}
          unit="W"
          min={50}
          max={600}
          value={plan.ftp}
          onChange={plan.setFtp}
        />
      )}
      {rides && importedFtp && importedFtp !== plan.ftp && (
        <Row label={"Use " + importedFtp + " W"} note="From Intervals.icu" onClick={() => plan.setFtp(importedFtp)} />
      )}
      {!runner && (
        <Switch
          label="Start with a ramp test"
          note={!plan.rampFits && "Needs a day with at least 45 min"}
          checked={plan.rampFits && plan.powerSource === "ramp"}
          disabled={!plan.rampFits}
          onChange={(on) => plan.setPowerSource(on ? "ramp" : "manual")}
        />
      )}
      {!runner && plan.rampFits && (
        <Switch
          label="Ramp test in easy weeks"
          checked={plan.retest}
          onChange={plan.setRetest}
        />
      )}
      {!runner && <ExperienceField value={plan.experience} onChange={plan.setExperience} />}
      {spare && (
        <Switch
          label="Extra recovery"
          note={runner ? "One hard run a week, every third week easy" : "Every third week is easy"}
          checked={plan.mastersMode}
          onChange={plan.setMastersMode}
        />
      )}
    </>
  );
}

/** How the weeks are divided, and what each part is for. */
export function Phases({ phases, run }) {
  const used = PHASES.filter(([, key]) => phases[key]);
  return (
    <div className="menu-row menu-tall">
      <div className="phase-bar" aria-hidden="true">
        {used.map(([name, key, color]) => (
          <span key={key} style={{ flexGrow: phases[key], background: color }} />
        ))}
      </div>
      <div className="phase-names">
        {used.map(([name, key, color, note, runNote]) => (
          <span key={key}>
            <b>
              <i style={{ background: color }} />
              {name}
            </b>
            <b>{phases[key]} wk</b>
            <small>{run ? runNote : note}</small>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Only for a rider who has planned something else on these days. */
export function ReplaceField({ plan }) {
  return plan.conflicts ? (
    <Switch
      label="Replace other workouts"
      note={plan.conflicts + (plan.conflicts === 1 ? " day" : " days") + " already planned"}
      checked={plan.replaceFuture}
      onChange={plan.setReplaceFuture}
    />
  ) : null;
}
