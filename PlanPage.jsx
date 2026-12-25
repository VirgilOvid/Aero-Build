// The Plan page of both builds. Without a plan it is the setup, step by step. With one it
// shows the weeks, and has three ways on: a pause, an edit, or another plan.
import React, { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Pencil, Repeat } from "lucide-react";
import { leaveUnsaved, unsaved } from "./Ask.jsx";
import { useBack } from "./back.mjs";
import { android } from "./platform.mjs";
import { Head, inShort, Shape, shortDay, title } from "./Desk.jsx";
import { Group, Row } from "./Menu.jsx";
import { dayNames, PHASES, ReplaceField, shortDate, span, weekLabel } from "./PlanFields.jsx";
import PlanSetup, { STEPS } from "./PlanSetup.jsx";
import { addDaysStr, DISCIPLINES, planOver, planWeeks, weekAt } from "./planner.mjs";
import { spanOf } from "./timeoff.mjs";
import { COLORS } from "./space/colors.js";
import { usePlan } from "./usePlan.js";
import "./plan.css";

const isEasy = (week) => week.weekRole === "Deload";
const colorOf = (week) => (isEasy(week) ? COLORS.easy : PHASES.find(([name]) => name === week.phase)?.[2] || COLORS.easy);

/** Every week as a bar, as high as its training load, and the rides of one of them. */
export function PlanWeeks({ weeks, current, ftp, openDay }) {
  const [first, last] = [weeks[0].week, weeks.at(-1).week]; // An edited plan starts with the week of today.
  const [week, setWeek] = useState(Math.min(last, Math.max(first, current || 1)));
  const top = Math.max(1, ...weeks.map((w) => w.totalTss));
  const shown = weeks.find((w) => w.week === week) ?? weeks[0];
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
              {[weekLabel(shown), shown.totalMin > 0 && span(shown.totalMin), `${shown.totalTss} TSS`].filter(Boolean).join(" • ")}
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
            .filter((d) => d.workout)
            .map(({ date, workout: w }) => {
              const Ride = openDay ? "button" : "div";
              return (
                <li key={date}>
                  <Ride {...(openDay && { type: "button", onClick: () => openDay(date) })}>
                    <small>{shortDay(date)}</small>
                    <Shape workout={w} />
                    <span>
                      {title(w)}
                      <small>
                        {inShort(w, ftp, !android)}
                      </small>
                    </span>
                  </Ride>
                </li>
              );
            })}
        </ul>
      </section>
    </div>
  );
}

function Current({ desk, activePlanMeta: meta, plans, calendar, profile, today, rode, timeOff, onTimeOff, setEditing, openDay }) {
  const { config } = meta;
  const weeks = useMemo(() => planWeeks(meta, plans, calendar), [meta, plans, calendar]);
  const week = weekAt(config, today);
  const over = planOver(config, today) || today === config.eventDate;
  const name = config.disciplineName || "Plan";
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
      <PlanWeeks weeks={weeks} current={week} ftp={profile.ftp} openDay={openDay} />
    </div>
  );
}

/** One row for each step of the setup, and what the plan becomes. */
function Edit({ desk, plan, meta, plans, calendar, today, profile, importedFtp, busy, onLeave: leave }) {
  const [step, setStep] = useState(-1);
  const { preview, changed } = plan;
  useBack(step < 0, leave);
  const old = useMemo(() => planWeeks(meta, plans, calendar), [meta, plans, calendar]);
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
  const goal = DISCIPLINES.find((d) => d.id === plan.disciplineId)?.name;
  const { weeklyHours } = preview.shape;
  const notes = [
    [
      goal,
      plan.lengthMode === "event" && plan.eventDate ? "Event " + shortDate(plan.eventDate) : plan.totalWeeks + " weeks",
      plan.startDate > today && "Starts " + shortDate(plan.startDate),
    ].filter(Boolean).join(" • "),
    plan.days.length ? `${dayNames(plan.days)} • ${span(weeklyHours * 60)} a week` : "",
    `FTP ${plan.ftp} W`,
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
      <PlanWeeks weeks={changed ? plan.weeks : old} current={weekAt(changed ? preview.config : meta.config, today)} ftp={plan.ftp} />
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
