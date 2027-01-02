// The desktop's Calendar: a month, a week, or the rides that were recorded.
import React, { useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, MoreHorizontal, Play } from "lucide-react";
import { Years } from "./Years.jsx";
import { ActivityTotals, amounts, Done } from "./ActivityTotals.jsx";
import { Bars, Facts, Head, Item, longDay, Numbers, onDay, Popover, shortDay, span, Tabs, title, useRemembered } from "./Desk.jsx";
import { RideDialog } from "./DeskDialogs.jsx";
import { ZONES } from "./IntervalProfileChart";
import { PowerChart } from "./PowerChart.jsx";
import { dayShows, isDone, isSecret, nameOf, onBike, SECRET, sourceOf } from "./outside.mjs";
import { addDaysStr } from "./planner.mjs";
import { causeText } from "./causes.mjs";
import { RouteMap } from "./RouteMap.jsx";
import { DeskSession, sessionLabel, SessionLine } from "./Sessions.jsx";
import { brokenOff, effortText } from "./levels.mjs";
import { timeSpan } from "./PlanFields.jsx";
import { feltText } from "./StartSurvey.jsx";
import { notShown } from "./sessions.mjs";
import { deeds, distance, hasRoute, KINDS, timeOf } from "./totals.mjs";
import { findWorkout, needsUpdate, rideKcal, UPDATE_HINT, workoutKcal } from "./training.mjs";

const weekday = (key) => (new Date(key + "T12:00:00").getDay() + 6) % 7; // From Monday
export const monday = (key) => addDaysStr(key, -weekday(key));
export const weekOf = (key) => Array.from({ length: 7 }, (_, i) => addDaysStr(monday(key), i));
const sum = (list, value) => list.reduce((n, item) => n + (value(item) || 0), 0);

function RideMenu({ ride, busy, uploads, onExport, onDelete, onForget }) {
  const save = (label, format, close) => (
    <Item
      label={label}
      disabled={busy}
      onClick={() => {
        close();
        onExport(ride, false, format);
      }}
    />
  );
  // The other app has the files.
  if (ride.outside)
    return (
      <Popover name={"More about " + ride.name} label="" icon={<MoreHorizontal size={18} />}>
        {(close) => (
          <Item
            label="Don’t count"
            onClick={() => {
              close();
              onForget(ride);
            }}
          />
        )}
      </Popover>
    );
  return (
    <Popover name={"Export or delete " + ride.name} label="" icon={<MoreHorizontal size={18} />} disabled={busy}>
      {(close) => (
        <>
          {save("Save FIT", "fit", close)}
          {save("Save TCX", "tcx", close)}
          {save("Save sensors (CSV)", "sensors", close)}
          {save("Save ERG report (CSV)", "erg", close)}
          {uploads && !ride.uploaded && (
            <>
              <hr />
              <Item
                label={ride.queued ? "Try the upload again" : "Upload to Intervals.icu"}
                onClick={() => {
                  close();
                  onExport(ride, true);
                }}
              />
            </>
          )}
          <hr />
          <Item
            label="Delete ride"
            className="item danger"
            disabled={busy}
            onClick={() => {
              close();
              onDelete(ride);
            }}
          />
        </>
      )}
    </Popover>
  );
}

const rideFacts = (r, far) => [
  timeOf(r.seconds),
  ...(far ? [far] : []),
  [r.tss, "TSS"],
  [rideKcal(r.avgWatts, r.seconds), "kcal"],
];
const activityFacts = (a, far) =>
  [a.seconds && timeOf(a.seconds), far, a.tss != null && [a.tss, "TSS"], a.kcal && [a.kcal, "kcal"]].filter(Boolean);

function DayPanel({ sports, day, imperial, off, hasPlan, starts, event, today, ftp, menu, outside, onOpen, onSave, onStart, onChoose, onMove, onRemove }) {
  const { key, plan, update, meta, did, rides, external, sessions } = day;
  const phase = (plan && meta) || sessions.find((s) => s.phase);
  // What is a run of the plan is there once, with its plan.
  const planned = (activity) => sports.sessions.byActivity.get(String(activity.id));
  const past = key < today;
  const far = (deed) => distance(deed.meters, imperial, deed.kind);
  const map = ({ kind, activity }) => activity && kind !== "indoor" && hasRoute(activity) && <RouteMap id={activity.id} load={outside.track} />;
  return (
    <aside className="details" aria-label={longDay(key)}>
      <small>
        {shortDay(key)}
        {phase && key >= starts && ` · ${phase.phase}, week ${phase.week}`}
      </small>
      {key === event && <h2>Event</h2>}
      {did.filter((d) => d.log).map(({ log: r, ...deed }) => (
        <div key={r.id} className="recorded">
          <div className="line">
            <h2 className="grow">
              <Check size={18} strokeWidth={3} aria-label="Done:" /> {title(r)}
            </h2>
            {!r.unsaved && menu(r)}
          </div>
          {r.unsaved && <small>Not saved yet</small>}
          {r.outside && <small>{sourceOf(r)} · {r.outside}</small>}
          {map(deed)}
          <Numbers rows={rideFacts(r, far(deed))} />
          <button type="button" className={r.unsaved ? "btn go" : "btn"} onClick={() => (r.unsaved ? onSave() : onOpen(r.id))}>
            {r.unsaved ? "Save ride" : "Details"}
          </button>
        </div>
      ))}
      {did.filter((d) => !d.log && planned(d.activity)?.day !== key).map(({ activity: r, ...deed }) => (
        <div key={r.id} className="recorded">
          <h2>{nameOf(r)}</h2>
          {planned(r) && <small>Counts for {shortDay(planned(r).day)}</small>}
          {nameOf(r) !== KINDS[deed.kind] && <small>{isSecret(r) ? SECRET : KINDS[deed.kind]}</small>}
          {map({ ...deed, activity: r })}
          <Numbers rows={activityFacts(r, far(deed))} />
          {r.seconds > 0 && onBike(r) && key <= today && plan && !isDone(plan, key, rides) && (
            <button type="button" className="btn" disabled={outside.busy} onClick={() => outside.count(r, plan)}>
              Count as {title(plan)}
            </button>
          )}
        </div>
      ))}
      {plan && !(rides.length && past) && !rides.some((r) => isDone(plan, key, [r]) && !brokenOff(r, plan)) && (
        <>
          <h2>{title(plan)}</h2>
          {plan.brief && <small>{plan.brief}</small>}
          <PowerChart intervals={plan.intervals} ftp={ftp} height={150} />
          <Facts workout={plan} ftp={ftp} />
          {key === today && (
            <button type="button" className={rides.length ? "btn" : "btn go"} onClick={() => onStart(plan)}>
              <Play size={16} fill="currentColor" /> Start ride
            </button>
          )}
          {past ? (
            <small>Not done</small>
          ) : (
            <div className="line">
              <button type="button" className="btn" onClick={() => onChoose(key)}>
                Change
              </button>
              <button type="button" className="btn" onClick={() => onMove(plan, key)}>
                Move
              </button>
              <button type="button" className="btn" onClick={() => onRemove(key)}>
                Remove
              </button>
            </div>
          )}
        </>
      )}
      {sessions.map((s, i) => (
        <DeskSession key={s.id} s={s} first={!i && !(plan && !rides.length)} today={today} profile={sports.profile} sessions={sports.sessions} onMove={sports.onMove} onPick={sports.onPick} />
      ))}
      {!plan && !rides.length && !external.length && !sessions.length && key !== event && <p className="sub">{update ? UPDATE_HINT : off ? "Paused" : past || !hasPlan ? (sports.profile.sport === "run" ? "No workout" : "No ride") : "Rest day"}</p>}
      {!plan && !past && (
        <button type="button" className="btn" onClick={() => onChoose(key)}>
          {sessions.length ? "Add a ride" : "Add a workout"}
        </button>
      )}
    </aside>
  );
}

export default function DeskCalendar({
  sports, // Runs and swims: { profile, sessions, onMove, onPick }
  at,
  today,
  ftp,
  imperial,
  plans,
  planMeta,
  hasPlan,
  timeOff,
  logs,
  unsaved, // A ride that waits for the questions
  onSave,
  activities,
  since,
  library,
  fitness,
  onStart,
  onChoose,
  onMove,
  onRemove,
  exportRide,
  sending,
  uploads,
  onUploadAll,
  openRide,
  setOpenRide,
  outside,
  onDelete,
}) {
  const [kept, keep] = useRemembered("calendarView", "month");
  const [view, show] = useState(at?.view || kept);
  const [selected, select] = useState(at?.day || today);
  const [shown, setShown] = useState(50);
  // A plan stretches some workouts to the ride length, so their ids aren't in the library.
  const planned = useMemo(
    () => new Map(Object.entries(plans).map(([key, id]) => [key, findWorkout(library, id)])),
    [library, plans],
  );
  const all = useMemo(() => (unsaved ? [unsaved, ...logs] : logs), [unsaved, logs]);
  const day = (key) => {
    const did = deeds({ logs: all, activities, from: key, to: key });
    return {
      key,
      plan: planned.get(key),
      update: !planned.get(key) && needsUpdate(library, plans[key]),
      meta: planMeta?.dayMeta?.[key],
      sessions: sports.sessions.days[key] ?? [],
      lines: notShown(sports.sessions.days[key] ?? [], did),
      did,
      rides: did.flatMap(({ log }) => log ?? []),
      external: did.flatMap(({ log, activity }) => (log ? [] : activity)),
    };
  };
  const setView = (next) => {
    show(next);
    keep(next);
  };
  const menu = (ride) => (
    <RideMenu ride={ride} busy={!!sending} uploads={uploads} onExport={exportRide} onDelete={onDelete} onForget={outside.forget} />
  );
  const opened = logs.find((log) => log.id === openRide);
  const [year, month] = selected.split("-").map(Number);
  const first = selected.slice(0, 8) + "01";
  const days = (
    view === "week"
      ? weekOf(selected)
      : Array.from({ length: new Date(year, month, 0).getDate() }, (_, i) => addDaysStr(first, i))
  ).map(day);
  const move = (by) =>
    select(
      view === "week"
        ? addDaysStr(selected, by * 7)
        : new Date(Date.UTC(year, month - 1 + by, 1)).toISOString().slice(0, 10),
    );
  const waiting = logs.filter((l) => !l.uploaded).length;
  const load = sum(days, (d) => (d.plan?.tss ?? 0) + sum(d.sessions, (s) => s.workout.tss));
  const done = sum(days, (d) => sum(d.rides, (r) => r.tss) + sum(d.sessions, (s) => ((s.by || s.done) && s.tss)));
  const heading =
    view === "rides"
      ? "Rides"
      : view === "years"
      ? "Years"
      : view === "week"
        ? `${onDay(days[0].key, { month: "short", day: "numeric" })} – ${onDay(days[6].key, { month: "short", day: "numeric" })}`
        : onDay(first, { month: "long", year: "numeric" });
  const week = logs.filter((l) => l.dateLabel > addDaysStr(today, -7) && l.dateLabel <= today);

  const isOff = (key) => !!timeOff && key >= timeOff.from && key <= timeOff.to;
  /** What a day shows in the month and in the week. */
  function about(d) {
    const { plan, ridden, done } = dayShows(d, today);
    const event = d.key === planMeta?.config?.eventDate;
    const name = plan ? title(plan) : ridden ? title({ ...ridden, name: nameOf(ridden) }) : event ? "Event" : d.update && "Update Aero";
    return {
      name,
      plan,
      done,
      off: !name && isOff(d.key),
      color: plan ? ZONES[plan.zone].color : event ? "currentColor" : undefined,
      label: [
        longDay(d.key),
        name || (isOff(d.key) ? "paused" : !d.sessions.length && "no ride"),
        ...d.sessions.map(sessionLabel),
        done && "done",
        ...d.did.map((deed) => [KINDS[deed.kind], ...amounts(deed, imperial)].join(" ")),
      ]
        .filter(Boolean)
        .join(", "),
    };
  }
  return (
    <>
      <Head title={heading}>
        {["month", "week"].includes(view) && (
          <>
            <button type="button" className="btn" aria-label={"Previous " + view} onClick={() => move(-1)}>
              <ChevronLeft size={17} />
            </button>
            <button type="button" className="btn" onClick={() => select(today)}>
              Today
            </button>
            <button type="button" className="btn" aria-label={"Next " + view} onClick={() => move(1)}>
              <ChevronRight size={17} />
            </button>
          </>
        )}
        <Tabs
          label="View"
          value={view}
          options={[
            ["month", "Month"],
            ["week", "Week"],
            ["years", "Years"],
            ["rides", "Rides"],
          ]}
          onChange={setView}
        />
      </Head>
      {view === "years" ? (
        <Years logs={all} activities={activities} today={today} onOpen={(month) => {
          select(today.startsWith(month) ? today : month + "-01");
          setView("month");
        }} />
      ) : view === "rides" ? (
        <>
          <div className="line">
            <p className="sub grow">
              Last 7 days: {week.length} {week.length === 1 ? "ride" : "rides"} · {timeSpan(sum(week, (l) => l.seconds))} ·{" "}
              {sum(week, (l) => l.tss)} TSS
              {fitness && <><br />{fitness}</>}
            </p>
            {uploads && waiting > 0 && (
              <button type="button" className="btn" disabled={!!sending} onClick={onUploadAll}>
                {sending ? "Uploading…" : `Upload ${waiting} ${waiting === 1 ? "ride" : "rides"}`}
              </button>
            )}
          </div>
          {!logs.length && <p className="sub">No rides yet</p>}
          <ul className="list rides">
            {logs.slice(0, shown).map((r) => (
              <li key={r.id}>
                <span className="sub when">{shortDay(r.dateLabel)}</span>
                <span className="mini">
                  <Bars intervals={findWorkout(library, r.workoutId)?.intervals || []} />
                </span>
                <span className="grow">
                  <button type="button" className="name" onClick={() => setOpenRide(r.id)}>
                    {title(r)}
                  </button>
                  <small>
                    {[
                      r.avgWatts != null && r.avgWatts + " W",
                      effortText(r),
                      feltText(r),
                      causeText(r),
                      r.outside ? sourceOf(r) + " · " + r.outside : uploads && (r.uploaded ? "On Intervals.icu" : r.queued && "Upload failed"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                <Numbers rows={rideFacts(r)} />
                {menu(r)}
              </li>
            ))}
          </ul>
          {logs.length > shown && (
            <button type="button" className="btn more" onClick={() => setShown(shown + 50)}>
              Show more
            </button>
          )}
        </>
      ) : (
        <div className="split">
          <div>
            {view === "month" ? (
              <div className="month" data-pad-grid data-pad-opens=".details" style={{ "--weeks": Math.ceil((weekday(first) + days.length) / 7) }}>
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => (
                  <small key={name}>{name}</small>
                ))}
                {Array.from({ length: weekday(first) }, (_, i) => (
                  <div key={i} />
                ))}
                {days.map((d) => {
                  const { name, done, off, color, label } = about(d);
                  return (
                    <button
                      key={d.key}
                      type="button"
                      data-day={d.key}
                      aria-label={label}
                      aria-pressed={d.key === selected}
                      data-pad-first={d.key === selected || undefined}
                      aria-current={d.key === today ? "date" : undefined}
                      onClick={() => select(d.key)}
                    >
                      <span>
                        {+d.key.slice(8)}
                        {d.key === today && " Today"}
                        {done && <Check size={15} strokeWidth={3} />}
                      </span>
                      {name && <b style={{ borderColor: color }}>{name}</b>}
                      {d.lines.length > 0 && (
                        <small className="session-row">
                          {d.lines.map((s) => (
                            <SessionLine key={s.id} s={s} show={name || d.lines.length > 1 ? "time" : "name"} />
                          ))}
                        </small>
                      )}
                      {d.did.length > 0 && <Done list={d.did} imperial={imperial} />}
                      {off && <small>Paused</small>}
                    </button>
                  );
                })}
                {Array.from({ length: 6 - weekday(days.at(-1).key) }, (_, i) => (
                  <div key={"end" + i} />
                ))}
              </div>
            ) : (
              <ul className="list" data-pad-opens=".details">
                {days.map((d) => {
                  const { name, plan, done, off, label } = about(d);
                  return (
                    <li key={d.key}>
                      <button
                        type="button"
                        data-day={d.key}
                        aria-label={label}
                        aria-pressed={d.key === selected}
                        data-pad-first={d.key === selected || undefined}
                        aria-current={d.key === today ? "date" : undefined}
                        onClick={() => select(d.key)}
                      >
                        <span className="sub when">
                          {onDay(d.key, { weekday: "short" })} {+d.key.slice(8)}
                        </span>
                        {name || d.sessions.length ? (
                          <>
                            <span className="mini">{(plan || !name) && <Bars intervals={(plan ?? d.sessions[0].workout).intervals} />}</span>
                            <span className="grow">
                              {name} {done && <Check size={15} strokeWidth={3} />}
                              {d.lines.map((s) => (
                                <SessionLine key={s.id} s={s} show="both" />
                              ))}
                              {d.did.length > 0 && <Done list={d.did} imperial={imperial} most={4} />}
                            </span>
                            {plan && <span className="sub">{span(plan.durationMin)}</span>}
                            {plan && <span className="sub amount">{workoutKcal(plan, ftp)} kcal</span>}
                          </>
                        ) : (
                          <span className="sub">{off ? "Paused" : hasPlan ? "Rest" : "–"}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="sub totals">
              {load} TSS planned · {done} done
            </p>
            <ActivityTotals imperial={imperial} logs={all} activities={[...activities, ...sports.hand]} since={since} from={days[0].key} to={days.at(-1).key} />
          </div>
          <DayPanel
            key={selected}
            sports={sports}
            day={day(selected)}
            off={isOff(selected)}
            hasPlan={hasPlan}
            starts={planMeta?.config?.startDate}
            event={planMeta?.config?.eventDate}
            today={today}
            ftp={ftp}
            imperial={imperial}
            menu={menu}
            outside={outside}
            onOpen={setOpenRide}
            onSave={onSave}
            onStart={onStart}
            onChoose={onChoose}
            onMove={onMove}
            onRemove={onRemove}
          />
        </div>
      )}
      {opened && <RideDialog log={opened} ftp={ftp} onClose={() => setOpenRide("")} />}
    </>
  );
}
