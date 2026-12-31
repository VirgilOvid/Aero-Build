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
import { paceText, shownPace } from "./sports.mjs";
import { dayKey } from "./training.mjs";

export const PHASES = [
  ["Base", "base", "#1c67e3", "Endurance"],
  ["Build", "build", "#fa8c87", "Harder intervals"],
  ["Specialty", "specialty", "#f64137", "Event practice"],
  ["Taper", "taper", "#b9b9bb", "Less riding"],
];
const goals = {};
for (const { id, group, name } of DISCIPLINES)
  (goals[group.replace(" (Bike Split)", "")] ??= []).push([id, name.replace(/ \(.*\)/, "")]);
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
/** The time of a week, which the long rides can still build up to. */
export const weekTime = ({ shape, growth, sports }) => {
  const most = sports ? Math.round(sports.most / 15) * 15 : Math.round(shape.weeklyHours * 60);
  return `${growth.minutes < most ? "Up to " : ""}${span(most)} a week`;
};
export const dayNames = (days) => fromMonday(days).map((day) => DAY_NAMES[day]).join(", ");
export const weekLabel = (week) => (week.weekRole === "Deload" ? "Easy week" : week.phase);

/** `all` has the settings that a new plan doesn't ask for. */
export function GoalFields({ plan, all }) {
  return (
    <>
      <Choice label="Goal" value={plan.disciplineId} options={goals} onChange={plan.setDisciplineId} />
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
      {all && (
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

/** The days to run and to swim, with the most time for a week. The first weeks have less.
 * Without Intervals.icu, the athlete says how much it is now. */
export function SportFields({ plan }) {
  if (!plan.sports) return <Row label="Add runs or swims" onClick={plan.askSports} />;
  const time = (label, hours, days, most, onChange) =>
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
  const now = (label, hours, days, onChange) =>
    days.length > 0 && hours !== null && (
      <Slide label={label} text={hours ? span(hours * 60) + " a week" : "None"} value={hours} min={0} max={8} step={0.5} onChange={onChange} />
    );
  return (
    <>
      <Days label="Run on" names={DAY_NAMES} value={plan.runDays} onToggle={plan.toggleRun} />
      {now("Runs now", plan.runNow, plan.runDays, plan.setRunNow)}
      {time("Run time", plan.runHours, plan.runDays, plan.mostRun, plan.setRunHours)}
      <Days label="Swim on" names={DAY_NAMES} value={plan.swimDays} onToggle={plan.toggleSwim} />
      {now("Swims now", plan.swimNow, plan.swimDays, plan.setSwimNow)}
      {time("Swim time", plan.swimHours, plan.swimDays, plan.mostSwim, plan.setSwimHours)}
    </>
  );
}

/** A pace as "4:45", in the units of the rider. Saved in seconds a km or 100 m. */
export function PaceField({ sport, label, note, value, imperial, onChange }) {
  const [unit, by] = [shownPace(sport, 1, imperial)[1], shownPace(sport, 1, imperial)[0]];
  const [low, high] = sport === "run" ? [120, 900] : [40, 400];
  const [wrong, setWrong] = React.useState(0); // Shows the last good one again
  return (
    <Field
      key={wrong}
      type="text"
      inputMode="numeric"
      label={label}
      note={note}
      unit={unit}
      value={value ? paceText(value * by) : ""}
      onChange={(text) => {
        const [, min, sec] = /^(\d{1,2})[:.,](\d\d)$/.exec(text) ?? [];
        const seconds = Math.round((min * 60 + +sec) / by);
        if (seconds >= low && seconds <= high) onChange(seconds);
        else setWrong(wrong + 1);
      }}
    />
  );
}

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
      {!byWeek && fromMonday(plan.days).map((day) => (
        <Slide
          key={day}
          label={DAY_NAMES[day]}
          text={span(plan.limits[day])}
          value={plan.limits[day]}
          min={30}
          max={240}
          step={15}
          onChange={(minutes) => plan.setLimit(day, minutes)}
        />
      ))}
      {plan.warning && (
        <p role="status" className="plan-warning">
          {plan.warning}
        </p>
      )}
    </>
  );
}

export function FitnessFields({ plan, profile, importedFtp }) {
  return (
    <>
      {plan.runDays.length > 0 && (
        <PaceField sport="run" label="Run pace" note="Best for 1 hour" value={plan.runPace} imperial={profile.imperial} onChange={plan.setRunPace} />
      )}
      {plan.swimDays.length > 0 && (
        <PaceField sport="swim" label="Swim pace" note="Best for 1500 m" value={plan.swimPace} imperial={profile.imperial} onChange={plan.setSwimPace} />
      )}
      <Field
        label="FTP"
        note={plan.ftp !== profile.ftp && "Now " + profile.ftp + " W"}
        unit="W"
        min={50}
        max={600}
        value={plan.ftp}
        onChange={plan.setFtp}
      />
      {importedFtp && importedFtp !== plan.ftp && (
        <Row label={"Use " + importedFtp + " W"} note="From Intervals.icu" onClick={() => plan.setFtp(importedFtp)} />
      )}
      <Switch
        label="Start with a ramp test"
        note={!plan.rampFits && "Needs a day with at least 45 min"}
        checked={plan.rampFits && plan.powerSource === "ramp"}
        disabled={!plan.rampFits}
        onChange={(on) => plan.setPowerSource(on ? "ramp" : "manual")}
      />
      {plan.rampFits && (
        <Switch
          label="Ramp test in easy weeks"
          checked={plan.retest}
          onChange={plan.setRetest}
        />
      )}
      <ExperienceField value={plan.experience} onChange={plan.setExperience} />
      {plan.experience !== "beginner" && (
        <Switch
          label="Extra recovery"
          note="Every third week is easy"
          checked={plan.mastersMode}
          onChange={plan.setMastersMode}
        />
      )}
    </>
  );
}

/** How the weeks are divided, and what each part is for. */
export function Phases({ phases }) {
  const used = PHASES.filter(([, key]) => phases[key]);
  return (
    <div className="menu-row menu-tall">
      <div className="phase-bar" aria-hidden="true">
        {used.map(([name, key, color]) => (
          <span key={key} style={{ flexGrow: phases[key], background: color }} />
        ))}
      </div>
      <div className="phase-names">
        {used.map(([name, key, color, note]) => (
          <span key={key}>
            <b>
              <i style={{ background: color }} />
              {name}
            </b>
            <b>{phases[key]} wk</b>
            <small>{note}</small>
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
