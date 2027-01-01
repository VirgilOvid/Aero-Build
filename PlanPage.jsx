// The Plan page of both builds. Without a plan it is the setup, step by step. With one it
// shows the weeks, and has three ways on: a pause, an edit, or another plan.
import React, { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Flag, Pause, Pencil, Repeat } from "lucide-react";
import { leaveUnsaved, unsaved } from "./Ask.jsx";
import { useBack } from "./back.mjs";
import { android } from "./platform.mjs";
import { Head, inShort, Shape, shortDay, title } from "./Desk.jsx";
import { PlanSwitch } from "./Connections.jsx";
import { Group, Row } from "./Menu.jsx";
import { SportIcon } from "./ActivityTotals.jsx";
import { inBrief } from "./Sessions.jsx";
import { paceText, shownPace } from "./sports.mjs";
import { withSports } from "./sessions.mjs";
import { dayNames, PHASES, ReplaceField, runText, runWeek, shortDate, span, weekLabel, weekTime } from "./PlanFields.jsx";
import PlanSetup, { STEPS } from "./PlanSetup.jsx";
import { addDaysStr, daysBetween, DISCIPLINES, planOver, planWeeks, weekAt } from "./planner.mjs";
import { spanOf } from "./timeoff.mjs";
import { COLORS } from "./space/colors.js";
import { usePlan } from "./usePlan.js";
import "./plan.css";

const isEasy = (week) => week.weekRole === "Deload";
/** "Olympic Triathlon (Bike)" is all of it with runs and swims. */
const nameFor = (name = "", sports) => (sports ? name.replace(/ \(Bike\)$| Bike(?=\)$)/, "") : name);
/** The time of a week: all of it, or each sport if there is more than one. A runner's runs go
 * first. */
const timeOf = ({ totalMin, minutes = {} }) =>
  minutes.run || minutes.swim
    ? [["ride", "Ride"], ["run", "Run"], ["swim", "Swim"]]
        .sort(([a], [b]) => (minutes.run > minutes.ride ? (b === "run") - (a === "run") : 0))
        .filter(([id]) => minutes[id]).map(([id, name]) => `${name} ${span(minutes[id])}`)
    : totalMin > 0 && [span(totalMin)];
const colorOf = (week) => (isEasy(week) ? COLORS.easy : PHASES.find(([name]) => name === week.phase)?.[2] || COLORS.easy);

/** Every week as a bar, as high as its training load, and the rides of one of them. The last
 * one ends with the event of the plan's `config`. */
export function PlanWeeks({ weeks, config, current, ftp, paces, openDay }) {
  const [first, last] = [weeks[0].week, weeks.at(-1).week]; // An edited plan starts with the week of today.
  const [week, setWeek] = useState(Math.min(last, Math.max(first, current || 1)));
  const top = Math.max(1, ...weeks.map((w) => w.totalTss));
  const shown = weeks.find((w) => w.week === week) ?? weeks[0];
  const event = shown.week === last && config.eventDate;
  const restWeeks = event && shown.after && Math.ceil(daysBetween(event, shown.after.at(-1).day) / 7);
  const kinds = [
    ...PHASES.filter(([name]) => weeks.some((w) => w.phase === name && !isEasy(w))),
    ...(weeks.some(isEasy) ? [["Easy", "easy", COLORS.easy]] : []),
  ];
  return (
    <div className="plan-weeks">
      <section>
        <div className="plan-load" data-pad-grid data-many={weeks.length > 16 || undefined}>
          {weeks.map((w) => (
            <button
              key={w.week}
              type="button"
              aria-pressed={w === shown}
              aria-current={w.week === current ? "date" : undefined}
              aria-label={`Week ${w.week}, ${weekLabel(w)}, ${w.totalTss} TSS`}
              onClick={() => setWeek(w.week)}
            >
              <i style={{ "--part": w.totalTss / top, background: colorOf(w) }} />
              <span>{w.week}</span>
            </button>
          ))}
        </div>
        <p className="plan-kinds">
          {kinds.map(([name, , color]) => (
            <span key={name}>
              <i style={{ background: color }} />
              {name}
            </span>
          ))}
        </p>
      </section>
      <section>
        <div className="plan-week">
          <h2>
            Week {shown.week}
            <small>
              {(event && !shown.totalTss ? ["Event"] : [weekLabel(shown), ...(timeOf(shown) || []), `${shown.totalTss} TSS`]).filter(Boolean).join(" • ")}
            </small>
          </h2>
          <button type="button" aria-label="Previous week" disabled={shown.week === first} onClick={() => setWeek(shown.week - 1)}>
            <ChevronLeft size={20} />
          </button>
          <button type="button" aria-label="Next week" disabled={shown.week === last} onClick={() => setWeek(shown.week + 1)}>
            <ChevronRight size={20} />
          </button>
        </div>
        <ul className="plan-rides">
          {shown.days
            .flatMap(({ date, workout, sports = [] }) => [...(workout ? [{ date, workout }] : []), ...sports.map((s) => ({ date, workout: s.workout, s }))])
            .map(({ date, workout: w, s }, i, all) => {
              const first = all[i - 1]?.date !== date;
              const Ride = openDay ? "button" : "div";
              return (
                <li key={s?.id ?? date} data-same={!first || undefined}>
                  <Ride {...(openDay && { type: "button", onClick: () => openDay(date) })}>
                    <small aria-hidden={!first || undefined}>{first && shortDay(date)}</small>
                    <Shape workout={w} />
                    <span>
                      <span className="session-head">
                        {s && <SportIcon sport={s.sport} size={17} />} {s ? w.name : title(w)}
                      </span>
                      <small>
                        {s ? inBrief(s, paces) : inShort(w, ftp, !android)}
                      </small>
                    </span>
                  </Ride>
                </li>
              );
            })}
          {event && (
            <li>
              <div>
                <small>{shortDay(event)}</small>
                <Flag className="plan-flag" size={20} aria-hidden="true" />
                <span>
                  <span className="session-head">{config.disciplineName?.replace(/ \(.*\)/, "") ?? "Event"}</span>
                  <small>Event</small>
                </span>
              </div>
            </li>
          )}
          {restWeeks > 0 && (
            <li>
              <div>
                <small>{shortDay(shown.after[0].day)}</small>
                <span className="plan-flag" aria-hidden="true"><SportIcon sport="run" size={20} /></span>
                <span>
                  <span className="session-head">After the race</span>
                  <small>{restWeeks === 1 ? "1 easy week" : restWeeks + " easy weeks"}</small>
                </span>
              </div>
            </li>
          )}
        </ul>
      </section>
    </div>
  );
}

function Current({ sessionDays, desk, planOut, onConnect, activePlanMeta: meta, plans, calendar, profile, today, rode, timeOff, onTimeOff, setEditing, openDay }) {
  const { config } = meta;
  const weeks = useMemo(() => withSports(planWeeks(meta, plans, calendar), config.startDate, sessionDays), [meta, plans, calendar, sessionDays]);
  const week = weekAt(config, today);
  const over = planOver(config, today) || today === config.eventDate;
  const name = nameFor(config.disciplineName, config.runDays || config.swimDays) || "Plan";
  const line = [
    over
      ? today === config.eventDate ? "Event today" : "Finished"
      : week ? `Week ${week} of ${config.totalWeeks}` : "Starts " + shortDate(config.startDate),
    config.eventDate && today < config.eventDate && "Event " + shortDate(config.eventDate),
    timeOff && `Paused ${shortDate(timeOff.from)} – ${shortDate(timeOff.to)}`,
  ]
    .filter(Boolean)
    .join(" • ");
  // A day may be left that has its ride already, or only the event.
  const done = over || !spanOf(meta, rode ? addDaysStr(today, 1) : today);
  const choices = (
    done
      ? [["New plan", Repeat, () => setEditing("again")]]
      : [
          [timeOff ? "Paused" : "Pause plan", Pause, onTimeOff, !!timeOff],
          ["Edit plan", Pencil, () => setEditing("edit")],
          ["Replace plan", Repeat, () => setEditing("new")],
        ]
  ).map(([label, Icon, run, on]) => (
    <button key={label} type="button" className={desk ? "btn" : undefined} data-on={on || undefined} onClick={run}>
      <Icon size={desk ? 16 : 20} />
      {label}
    </button>
  ));
  return (
    <div className="plan-page">
      {desk ? (
        <Head title={name}>{choices}</Head>
      ) : (
        <div className="plan-head">
          <h2>{name}</h2>
          <p>{line}</p>
          <div className="plan-choices">{choices}</div>
        </div>
      )}
      {desk && <p className="sub under-head">{line}</p>}
      {!over && (planOut || config.runDays) && (
        <Group>
          {planOut ? (
            <PlanSwitch label="Send to Intervals.icu" out={planOut} />
          ) : (
            <Row label="Send to a watch" note="With Intervals.icu" onClick={onConnect} />
          )}
        </Group>
      )}
      <PlanWeeks weeks={weeks} config={config} current={week} ftp={profile.ftp} paces={profile} openDay={openDay} />
    </div>
  );
}

/** One row for each step of the setup, and what the plan becomes. */
function Edit({ sessionDays, desk, plan, meta, plans, calendar, today, profile, importedFtp, busy, onLeave: leave }) {
  const [step, setStep] = useState(-1);
  const { preview, changed } = plan;
  useBack(step < 0, leave);
  const old = useMemo(() => withSports(planWeeks(meta, plans, calendar), meta.config.startDate, sessionDays), [meta, plans, calendar, sessionDays]);
  if (step >= 0)
    return (
      <Steps desk={desk} title="Edit plan">
        <PlanSetup
          plan={plan}
          profile={profile}
          importedFtp={importedFtp}
          only={step}
          onLeave={() => setStep(-1)}
          onClose={leave}
          inPage={desk}
        />
      </Steps>
    );
  const goal = nameFor(DISCIPLINES.find((d) => d.id === plan.disciplineId)?.name, plan.runDays.length || plan.swimDays.length);
  const runner = plan.sport === "run";
  const [swimSeconds, swimUnit] = shownPace("swim", plan.swimPace, profile.imperial);
  const notes = [
    [
      goal,
      plan.lengthMode === "event" && plan.eventDate ? "Event " + shortDate(plan.eventDate) : plan.totalWeeks + " weeks",
      plan.startDate > today && "Starts " + shortDate(plan.startDate),
    ].filter(Boolean).join(" • "),
    [
      ...(runner
        ? [`Run ${dayNames(plan.runDays)}`, plan.daysError ? "" : runWeek(preview), plan.days.length > 0 && "Ride " + dayNames(plan.days)]
        : [plan.days.length > 0 && `${dayNames(plan.days)} • ${weekTime(preview)}`, plan.runDays.length > 0 && "Run " + dayNames(plan.runDays)]),
      plan.swimDays.length > 0 && "Swim " + dayNames(plan.swimDays),
    ].filter(Boolean).join(" • "),
    [
      (!runner || plan.days.length > 0) && `FTP ${plan.ftp} W`,
      plan.runDays.length > 0 && plan.runPace && "Run " + runText({ ...plan, imperial: profile.imperial }),
      plan.swimDays.length > 0 && plan.swimPace && `Swim ${paceText(swimSeconds)} ${swimUnit}`,
    ].filter(Boolean).join(" • "),
  ];
  const save = (
    <button
      type="button"
      className={desk ? "btn go" : undefined}
      disabled={!changed || !plan.validFtp || !!plan.error || busy}
      onClick={plan.handleApply}
    >
      Save
    </button>
  );
  return (
    <div className="plan-page">
      {desk && (
        <Head title="Edit plan">
          <button type="button" className="text-btn" onClick={leave}>
            Cancel
          </button>
          {save}
        </Head>
      )}
      <div className="plan-steps">
        <Group>
          {notes.map((note, i) => (
            <Row key={i} label={STEPS[i]} note={note} onClick={() => setStep(i)} />
          ))}
        </Group>
      </div>
      {changed && plan.conflicts > 0 && (
        <Group>
          <ReplaceField plan={plan} />
        </Group>
      )}
      {plan.error && (
        <p className="plan-error" role="alert">
          {plan.error}
        </p>
      )}
      <PlanWeeks weeks={changed ? plan.weeks : old} config={(changed ? preview : meta).config} current={weekAt(changed ? preview.config : meta.config, today)} ftp={plan.ftp} paces={plan.paces} />
      {!desk && <div className="menu-foot">{save}</div>}
    </div>
  );
}

/** The desktop shows the steps in the page, with the way out above them. */
function Steps({ desk, title, onLeave, children }) {
  if (!desk) return children;
  return (
    <>
      <Head title={title}>
        {onLeave && (
          <button type="button" className="text-btn" onClick={onLeave}>
            Cancel
          </button>
        )}
      </Head>
      {children}
    </>
  );
}

function Editor({ desk, editing, onLeave, ...props }) {
  const plan = usePlan({ ...props, fresh: editing === "new" });
  useEffect(() => {
    unsaved.now = plan.changed;
    return () => {
      unsaved.now = false;
    };
  }, [plan.changed]);
  const leave = onLeave && (async () => {
    if (!(await leaveUnsaved())) return;
    unsaved.now = false;
    onLeave();
  });
  const parts = { plan, profile: props.profile, importedFtp: props.importedFtp, busy: props.pullingIcu, onLeave: leave };
  if (editing === "edit") return <Edit desk={desk} meta={props.activePlanMeta} {...props} {...parts} />;
  return (
    <Steps desk={desk} title={editing === "new" ? "Replace plan" : "New plan"} onLeave={props.activePlanMeta && leave}>
      <PlanSetup {...parts} onLeave={desk && !props.activePlanMeta ? undefined : leave} inPage={desk} />
    </Steps>
  );
}

/** `editing` is "edit", "new" for another plan, or "again" for one after a finished plan. */
export default function PlanPage({ editing, setEditing, ...props }) {
  const meta = props.activePlanMeta;
  if (meta?.config?.startDate && meta.dayMeta && !editing) return <Current setEditing={setEditing} {...props} />;
  return <Editor key={editing} editing={editing} {...props} />;
}
