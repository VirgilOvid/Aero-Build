// The Calendar screen of the Android app: the next seven days, or a month.
import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Sheet } from "./AndroidShell";
import { Shape, title } from "./Desk.jsx";
import { ZONES } from "./IntervalProfileChart";
import { PowerChart } from "./PowerChart.jsx";
import { Group, Row } from "./Menu.jsx";
import { aboutOf, dayShows, isDone, nameOf } from "./outside.mjs";
import { addDaysStr } from "./planner.mjs";
import { findWorkout, workoutKcal } from "./training.mjs";

const at = (key) => new Date(key + "T12:00:00");
const format = (key, options) => at(key).toLocaleDateString(undefined, options);
const weekdays = ["M", "T", "W", "T", "F", "S", "S"];

export default function MobileCalendar({
  openAt, // A day
  today,
  monthly,
  setMonthly,
  plans,
  onMove,
  onRemove,
  onOpen,
  timeOff,
  hasPlan,
  onPlan,
  logs,
  activities,
  outside,
  library,
  ftp,
  launch,
  onAdd,
  waiting,
  uploading,
  onUpload,
}) {
  const [selected, select] = useState(openAt ?? today);
  const [open, setOpen] = useState("");
  const find = (id) => findWorkout(library, id);
  const day = (key) => ({
    key,
    plan: find(plans[key]),
    rides: logs.filter((l) => l.dateLabel === key),
    other: activities.filter((a) => a.day === key),
    off: !!timeOff && key >= timeOff.from && key <= timeOff.to,
  });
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

  const first = selected.slice(0, 8) + "01";
  const count = new Date(at(first).getFullYear(), at(first).getMonth() + 1, 0).getDate();
  const month = monthly ? Array.from({ length: count }, (_, i) => day(addDaysStr(first, i))) : [];
  const move = (by) => {
    const next = at(first);
    next.setMonth(next.getMonth() + by);
    select(addDaysStr(first, Math.round((next - at(first)) / 86400e3)));
  };

  const openDay = open && day(open);
  const planRow = ({ key, plan }) =>
    plan && (
      <button key={key} type="button" className="menu-row" onClick={() => setOpen(key)}>
        <Shape workout={plan} />
        <span className="menu-text">
          <span className="menu-label">{title(plan)}</span>
          <span className="menu-note">
            {plan.durationMin} min • {workoutKcal(plan, ftp)} kcal
          </span>
        </span>
        <ChevronRight size={18} className="menu-more" />
      </button>
    );
  const details = (d) => (
    <>
      {d.rides.map((ride) => (
        <Row key={ride.id} icon={Check} onClick={() => onOpen(ride.id)} label={title(ride)} note={[ride.outside, `${Math.round(ride.seconds / 60)} min`, `${ride.tss ?? "—"} TSS`].filter(Boolean).join(" • ")} />
      ))}
      {d.other.map((ride) => (
        <Row
          key={ride.id}
          icon={Check}
          label={nameOf(ride)}
          note={aboutOf(ride).join(" • ")}
        >
          {ride.seconds > 0 && d.key <= today && d.plan && !isDone(d.plan, d.key, d.rides) && (
            <button type="button" className="menu-action" disabled={outside.busy} aria-label={"Count as " + title(d.plan)} onClick={() => outside.count(ride, d.plan)}>
              Count
            </button>
          )}
        </Row>
      ))}
      {!isDone(d.plan, d.key, d.rides) && planRow(d)}
      {d.off && !d.plan && <Row label="Paused" />}
      {!d.off && !d.plan && d.key >= today && <Row icon={Plus} label="Add a workout" onClick={() => onAdd(d.key)} />}
      {!d.off && !d.plan && d.key < today && !d.rides.length && !d.other.length && <Row label="No rides" />}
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
            ].map(([value, name]) => (
              <button key={name} type="button" aria-pressed={monthly === value} onClick={() => setMonthly(value)}>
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
        {monthly ? (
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
                  aria-label={format(d.key, { weekday: "long", month: "long", day: "numeric" }) + (d.plan ? ", " + title(d.plan) : "")}
                  aria-pressed={d.key === selected}
                  aria-current={d.key === today ? "date" : undefined}
                  style={i ? undefined : { gridColumnStart: ((at(first).getDay() + 6) % 7) + 1 }}
                  onClick={() => select(d.key)}
                >
                  {i + 1}
                  <i>
                    {dayShows({ ...d, external: d.other }, today).plan && <b style={{ background: ZONES[d.plan.zone].color }} />}
                    {(d.rides.length > 0 || d.other.length > 0) && <Check size={12} strokeWidth={4} />}
                  </i>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="menu-status">
            {planned.length
              ? `${(planned.reduce((n, w) => n + w.durationMin, 0) / 60).toFixed(1)} h • ` +
                `${planned.reduce((n, w) => n + w.tss, 0)} TSS planned`
              : timeOff?.from <= today
                ? "Paused until " + format(timeOff.to, { month: "short", day: "numeric" })
                : "Nothing planned in the next 7 days"}
          </p>
        )}
      </div>

      <div className="menus">
        {monthly ? (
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
            {format(open, { weekday: "long", month: "short", day: "numeric" })} • {openDay.plan.durationMin} min •{" "}
            {workoutKcal(openDay.plan, ftp)} kcal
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
