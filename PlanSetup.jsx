// The setup of a training plan, one question at a time.
import React, { useState } from "react";
import { useBack } from "./back.mjs";
import { Group } from "./Menu.jsx";
import {
  CrossFields, DayFields, dayNames, FitnessFields, GoalFields, Phases, ReplaceField, RunFields, runWeek, shortDate, span, SportFields, weekTime,
} from "./PlanFields.jsx";
import { PlanWeeks } from "./PlanPage.jsx";
import Setup from "./Setup.jsx";

/** What came of the days for the other sports. A week has room for some runs and a free day. */
function sportText({ sports }, runDays) {
  if (!sports) return [];
  const { run, longRun, hardRuns, free } = sports;
  return [
    run.length < runDays.length && "Run " + dayNames(run),
    longRun != null && "Long run " + dayNames([longRun]),
    hardRuns.length > 0 && (hardRuns.length > 1 ? "Harder runs " : "Harder run ") + dayNames(hardRuns),
    free != null && dayNames([free]) + " free",
  ];
}

/** What a runner's wish needs, if the plan doesn't get to it. */
function needText({ runHours, preview: { sports } }) {
  if (!sports.needs || Math.max(...sports.weeks.map((w) => w.run)) > runHours * 60 - 15) return "";
  return `${span(runHours * 60)} needs ${sports.run.length < sports.needs ? sports.needs + " days to run" : "more weeks"}`;
}

/** What the chosen days make of a week. */
function weekText(plan) {
  const { sport, days, daysError, preview, runDays } = plan;
  if (daysError) return daysError;
  if (sport === "run") {
    const { run, ride, swim } = preview.sports;
    const full = new Set([...run, ...ride, ...swim]).size === 7;
    return [needText(plan), runWeek(preview), ...sportText(preview, runDays), full && "No rest day"].filter(Boolean).join(" • ");
  }
  const { long, hard } = preview.shape;
  const [from, to] = preview.growth.long;
  const parts = [
    weekTime(preview),
    long.length > 0 &&
      (long.length > 1 ? "Long rides " : "Long ride ") + dayNames(long) + (from < to ? ` from ${span(from)} to ${span(to)}` : ""),
    hard.length > 0 && (hard.length > 1 ? "Harder rides " : "Harder ride ") + dayNames(hard),
    ...sportText(preview, runDays),
    !preview.sports && days.length === 7 && "No rest day",
  ];
  return parts.filter(Boolean).join(" • ");
}

/** The names of the steps with settings. The last one shows the plan. */
export const STEPS = ["Goal", "Days", "Fitness"];

/** `only` is the one step that an edited plan opens. `inPage` is for the desktop, whose
 * page has the way out. */
export default function PlanSetup({ plan, profile, importedFtp, busy, only, onLeave, onClose = onLeave, inPage }) {
  const [at, setStep] = useState(0);
  const step = only ?? at;
  const { preview } = plan;
  const back = () => (at ? setStep(at - 1) : onLeave());
  useBack(at > 0 || !!onLeave, back);
  const next = (disabled) =>
    only == null ? { label: "Continue", run: () => setStep(at + 1), disabled } : { label: "Done", run: onLeave, disabled };
  const view = [
    {
      body: (
        <>
          <Group>
            <GoalFields plan={plan} all={only != null} />
          </Group>
          {!plan.dateError && (
            <Group title="How it builds">
              <Phases phases={preview.phases} run={plan.sport === "run"} />
            </Group>
          )}
        </>
      ),
      status: plan.dateError,
      main: next(!!plan.dateError),
    },
    {
      body: plan.sport === "run" ? (
        <>
          <Group>
            <RunFields plan={plan} />
          </Group>
          <Group title="Cross-training">
            <CrossFields plan={plan} />
          </Group>
        </>
      ) : (
        <>
          <Group>
            <DayFields plan={plan} />
          </Group>
          <Group>
            <SportFields plan={plan} />
          </Group>
        </>
      ),
      status: weekText(plan),
      main: next(!!plan.daysError),
    },
    {
      body: (
        <Group>
          <FitnessFields plan={plan} profile={profile} importedFtp={importedFtp} />
        </Group>
      ),
      main: next(!plan.validFtp),
    },
    {
      body: (
        <>
          <PlanWeeks weeks={plan.weeks} config={plan.preview.config} ftp={plan.ftp} paces={plan.paces} />
          {plan.conflicts > 0 && (
            <Group>
              <ReplaceField plan={plan} />
            </Group>
          )}
        </>
      ),
      status: [plan.warning, plan.hasPlan && `Replaces the current plan from ${shortDate(preview.from)}.`].filter(Boolean).join(" "),
      main: { label: "Add to calendar", run: plan.handleApply, disabled: !!plan.error || !plan.validFtp || busy },
    },
  ][step];
  return (
    <Setup
      name={only == null ? "Make a plan" : "Edit plan"}
      head={only == null ? `Step ${step + 1} of 4` : ""}
      page={step}
      view={{ title: STEPS[step] ?? "Plan", ...view }}
      onBack={(at > 0 || only != null) && back}
      onClose={!inPage && onClose}
      inPage={inPage}
    />
  );
}
