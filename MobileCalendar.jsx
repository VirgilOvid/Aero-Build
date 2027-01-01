// The Calendar screen of the Android app: the next seven days, or a month.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Flag, Plus } from "lucide-react";
import { ActivityTotals, amounts } from "./ActivityTotals.jsx";
import { Years } from "./Years.jsx";
import { Sheet } from "./AndroidShell";
import { inShort, Shape, title } from "./Desk.jsx";
import { ZONES } from "./IntervalProfileChart";
import { PowerChart } from "./PowerChart.jsx";
import { Group, Row } from "./Menu.jsx";
import { brokenOff } from "./levels.mjs";
import { dayShows, isDone, isSecret, nameOf, onBike, SECRET } from "./outside.mjs";
import { addDaysStr } from "./planner.mjs";
import { RouteMap } from "./RouteMap.jsx";
import { sessionLabel, SessionRows } from "./Sessions.jsx";
import { isChecked } from "./sessions.mjs";
import { deeds, hasRoute, KINDS } from "./totals.mjs";
import { findWorkout, needsUpdate, UPDATE_HINT } from "./training.mjs";

const at = (key) => new Date(key + "T12:00:00");
const format = (key, options) => at(key).toLocaleDateString(undefined, options);
const weekdays = ["M", "T", "W", "T", "F", "S", "S"];

export default function MobileCalendar({
  sports, // Runs and swims: { today, profile, sessions, onMove, onPick }
  openAt, // A day
  today,
  monthly,
  setMonthly,
  plans,
  onMove,
  onRemove,
  onOpen,
  timeOff,
  event,
  hasPlan,
  onPlan,
  logs,
  unsaved, // A ride that waits for the questions
  onSave,
  activities,
  since,
  outside,
  library,
  ftp,
  imperial,
  launch,
  onAdd,
  waiting,
  uploading,
  onUpload,
}) {
  const [selected, select] = useState(openAt ?? today);
  const [open, setOpen] = useState("");
  const [yearly, setYearly] = useState(false);
  const find = (id) => findWorkout(library, id);
  const all = useMemo(() => (unsaved ? [unsaved, ...logs] : logs), [unsaved, logs]);
  const day = (key) => {
    const did = deeds({ logs: all, activities, from: key, to: key });
    return {
      key,
      plan: find(plans[key]),
      update: needsUpdate(library, plans[key]),
      did,
      rides: did.flatMap(({ log }) => log ?? []),
      other: did.flatMap(({ log, activity }) => (log ? [] : activity)),
      off: !!timeOff && key >= timeOff.from && key <= timeOff.to,
      sessions: sports.sessions.days[key] ?? [],
    };
  };
  // On a small phone, the rides of a chosen day are below the screen.
  const list = useRef(null);
  const chosen = useRef(selected);
  useEffect(() => {
    if (chosen.current === selected) return;
    chosen.current = selected;
    if (monthly) list.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);
  const week = Array.from({ length: 7 }, (_, i) => day(addDaysStr(today, i)));
  const planned = week.filter((d) => !isDone(d.plan, d.key, d.rides)).map((d) => d.plan).filter(Boolean);
  planned.push(...week.flatMap((d) => d.sessions.filter((s) => !s.by && !s.done).map((s) => s.workout)));
  // What is a run of the plan is there once, with its plan.
  const counted = (activity) => sports.sessions.byActivity.get(String(activity.id));

  const first = selected.slice(0, 8) + "01";
  const count = new Date(at(first).getFullYear(), at(first).getMonth() + 1, 0).getDate();
  const month = monthly
    ? Array.from({ length: count }, (_, i) => day(addDaysStr(first, i))).map((d) => ({ ...d, shows: dayShows({ ...d, external: d.other }, today) }))
    : [];
  const move = (by) => {
    const next = at(first);
    next.setMonth(next.getMonth() + by);
    chosen.current = addDaysStr(first, Math.round((next - at(first)) / 86400e3)); // The arrows stay in view
    select(chosen.current);
  };

  const openDay = open && day(open);
  const planRow = ({ key, plan }) =>
    plan && (
      <button key={key} type="button" className="menu-row" onClick={() => setOpen(key)}>
        <Shape workout={plan} />
        <span className="menu-text">
          <span className="menu-label">{title(plan)}</span>
          <span className="menu-note">
            {inShort(plan, ftp)}
          </span>
        </span>
        <ChevronRight size={18} className="menu-more" />
      </button>
    );
  const map = ({ kind, activity }) => activity && kind !== "indoor" && hasRoute(activity) && <RouteMap id={activity.id} load={outside.track} />;
  const details = (d) => (
    <>
      {d.did.filter((deed) => deed.log).map(({ log: ride, ...deed }) => (
        <React.Fragment key={ride.id}>
          <Row icon={Check} onClick={() => (ride.unsaved ? onSave() : onOpen(ride.id))} label={title(ride)} note={[ride.unsaved && "Not saved yet", ride.outside, ...amounts(deed, imperial), `${ride.tss ?? "—"} TSS`].filter(Boolean).join(" • ")} />
          {map(deed)}
        </React.Fragment>
      ))}
      {d.did.filter((deed) => !deed.log && counted(deed.activity)?.day !== d.key).map(({ activity: ride, ...deed }) => (
        <React.Fragment key={ride.id}>
          <Row
            icon={Check}
            label={nameOf(ride)}
            note={isSecret(ride) ? SECRET : [KINDS[deed.kind], counted(ride) && "for " + format(counted(ride).day, { weekday: "short" }), ...amounts(deed, imperial), ride.tss != null && ride.tss + " TSS"].filter(Boolean).join(" • ")}
          >
            {ride.seconds > 0 && onBike(ride) && d.key <= today && d.plan && !isDone(d.plan, d.key, d.rides) && (
              <button type="button" className="menu-action" disabled={outside.busy} aria-label={"Count as " + title(d.plan)} onClick={() => outside.count(ride, d.plan)}>
                Count
              </button>
            )}
          </Row>
          {map({ ...deed, activity: ride })}
        </React.Fragment>
      ))}
      {d.key === event && <Row icon={Flag} label="Event" />}
      {!d.rides.some((ride) => isDone(d.plan, d.key, [ride]) && (d.key < today || !brokenOff(ride, d.plan))) && planRow(d)}
      {d.sessions.length > 0 && <SessionRows list={d.sessions} {...sports} />}
      {d.update && <Row label={UPDATE_HINT} />}
      {d.off && !d.plan && !d.update && <Row label="Paused" />}
      {!d.off && !d.plan && d.key >= today && <Row icon={Plus} label={d.sessions.length ? "Add a ride" : "Add a workout"} onClick={() => onAdd(d.key)} />}
      {!d.off && !d.plan && d.key < today && !d.rides.length && !d.other.length && !d.sessions.length && <Row label={sports.profile.sport === "run" ? "No workout" : "No rides"} />}
    </>
  );

  return (
    <div className="menus menus-wide">
      <div className="menus">
        <div className="calendar-head">
          <span className="segments" role="group" aria-label="View">
            {[
              [false, "Week"],
              [true, "Month"],
              ["years", "Years"],
            ].map(([value, name]) => (
              <button key={name} type="button" aria-pressed={(yearly ? "years" : monthly) === value} onClick={() => (setYearly(value === "years"), value !== "years" && setMonthly(value))}>
                {name}
              </button>
            ))}
          </span>
          <button type="button" className="menu-action" onClick={onPlan}>
            {hasPlan ? "Plan" : "Make a plan"}
          </button>
        </div>
        {waiting > 0 && (
          <div className="menu-rows">
            <Row
              label={waiting === 1 ? "1 ride to upload" : waiting + " rides to upload"}
              note={uploading ? "Uploading…" : "To Intervals.icu"}
              disabled={uploading}
              onClick={onUpload}
            />
          </div>
        )}
        {yearly ? (
          <Years logs={all} activities={activities} today={today} onOpen={(month) => {
            chosen.current = today.startsWith(month) ? today : month + "-01";
            select(chosen.current);
            setMonthly(true);
            setYearly(false);
          }} />
        ) : monthly ? (
          <div className="menu-rows month">
            <div className="month-head">
              <button type="button" className="icon-button" aria-label="Previous month" onClick={() => move(-1)}>
                <ChevronLeft size={22} />
              </button>
              <button type="button" onClick={() => select(today)}>
                {format(first, { month: "long", year: "numeric" })}
              </button>
              <button type="button" className="icon-button" aria-label="Next month" onClick={() => move(1)}>
                <ChevronRight size={22} />
              </button>
            </div>
            <div className="month-days">
              {weekdays.map((name, i) => (
                <span key={i}>{name}</span>
              ))}
              {month.map((d, i) => (
                <button
                  key={d.key}
                  type="button"
                  aria-label={[format(d.key, { weekday: "long", month: "long", day: "numeric" }), d.plan && title(d.plan), ...d.sessions.map(sessionLabel), d.key === event && "event", (d.shows.done || d.sessions.some(isChecked)) && "done"].filter(Boolean).join(", ")}
                  aria-pressed={d.key === selected}
                  aria-current={d.key === today ? "date" : undefined}
                  style={i ? undefined : { gridColumnStart: ((at(first).getDay() + 6) % 7) + 1 }}
                  onClick={() => select(d.key)}
                >
                  {i + 1}
                  <i>
                    {d.shows.plan && <b style={{ background: ZONES[d.plan.zone].color }} />}
                    {d.sessions.filter((s) => !isChecked(s)).map((s) => (
                      <b key={s.id} style={{ background: ZONES[s.workout.zone].color }} />
                    ))}
                    {d.key === event && <Flag size={12} strokeWidth={3} />}
                    {(d.shows.done || d.sessions.some(isChecked)) && <Check size={12} strokeWidth={4} />}
                  </i>
                </button>
              ))}
            </div>
            <ActivityTotals imperial={imperial} logs={all} activities={[...activities, ...sports.hand]} since={since} from={first} to={month.at(-1).key} />
          </div>
        ) : (
          <p className="menu-status">
            {planned.length
              ? `${(planned.reduce((n, w) => n + w.durationMin, 0) / 60).toFixed(1)} h • ` +
                `${planned.reduce((n, w) => n + w.tss, 0)} TSS planned`
              : timeOff?.from <= today
                ? "Paused until " + format(timeOff.to, { month: "short", day: "numeric" })
                : week.some((d) => d.update)
                  ? "Update Aero"
                  : "Nothing planned in the next 7 days"}
          </p>
        )}
      </div>

      <div className="menus">
        {yearly ? null : monthly ? (
          <div ref={list} className="day-list">
            <Group title={format(selected, { weekday: "long", month: "short", day: "numeric" })}>
              {details(day(selected))}
            </Group>
          </div>
        ) : (
          <div className="menu-rows">
            {week.map((d) => (
              <div key={d.key} className="agenda">
                <span className={d.key === today ? "on" : ""}>
                  {format(d.key, { weekday: "short" })}
                  <b>{+d.key.slice(8)}</b>
                </span>
                <div>{details(d)}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {openDay?.plan && (
        <Sheet
          label={title(openDay.plan)}
          onClose={() => setOpen("")}
          footer={
            open === today && (
              <button onClick={() => launch({ workout: openDay.plan, scale: 100, layout: "single" })}>Start</button>
            )
          }
        >
          <p className="menu-note">
            {format(open, { weekday: "short", month: "short", day: "numeric" })} • {inShort(openDay.plan, ftp, true)}
          </p>
          <PowerChart intervals={openDay.plan.intervals} ftp={ftp} height={160} />
          <div className="menu-rows">
            {open < today ? (
              <Row label="Not done" />
            ) : (
              <>
                <Row label="Change" onClick={() => onAdd(open)} />
                <Row
                  label="Move"
                  onClick={() => {
                    setOpen("");
                    onMove(openDay.plan, open);
                  }}
                />
                <Row
                  label="Remove"
                  tone="danger"
                  onClick={() => {
                    setOpen("");
                    onRemove(open);
                  }}
                />
              </>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
