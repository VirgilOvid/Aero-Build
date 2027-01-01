// Today on the desktop: one workout, and a menu to change it.
import React from "react";
import { Check, ChevronDown, ChevronRight, Play } from "lucide-react";
import { Bars, Connected, Facts, Head, Item, nextDay, onDay, Popover, span, title, Toggle } from "./Desk.jsx";
import { ZONES } from "./IntervalProfileChart";
import { PowerChart } from "./PowerChart.jsx";
import { SportIcon } from "./ActivityTotals.jsx";
import { timeSpan } from "./PlanFields.jsx";
import { canChange, CHOOSE, doneText, SessionLine, TodayRun, TodaySessions } from "./Sessions.jsx";
import { isChecked } from "./sessions.mjs";
import { UPDATE_HINT } from "./training.mjs";

/** One line above the workout that needs an answer. */
export const Notice = ({ children, actions }) => (
  <div className="notice" role="status">
    <span className="grow">{children}</span>
    {actions}
  </div>
);

/** Rides to choose with one click. The first word says what each one is. */
const Others = ({ label, rows, now, onUse }) => (
  <section className="others">
    <h2>{label}</h2>
    <div>
      {rows.map(([note, w]) => (
        <button key={w.id} type="button" title={w.name} aria-pressed={now ? now.id === w.id : undefined} onClick={() => onUse(w)}>
          <Bars intervals={w.intervals} />
          <span className="grow">
            <b>{title(w)}</b>
            <small>{[note, span(w.durationMin)].join(" · ")}</small>
          </span>
        </button>
      ))}
    </div>
  </section>
);

export default function DeskToday({
  today,
  workout,
  main, // A run or a swim in place of the ride, or before it
  mainKicker,
  noPlan,
  ran, // Without a plan
  rest,
  event,
  update,
  kicker,
  planned,
  original,
  done,
  options,
  alternates,
  trainNow,
  onTrainNow,
  runNow,
  onRunNow,
  hint,
  next,
  ftp,
  plex,
  onPlex,
  week,
  hasPlan,
  connected,
  issue,
  notices,
  onStart,
  onUse,
  onLibrary,
  onSports,
  onMove,
  onSkip,
  onSchedule,
  onRideAnyway,
  onPlan,
  onDayOpen,
  open,
  sports, // The runs and swims of today: { list, today, profile, sessions, onMove, onPick }
}) {
  const also = sports.list.filter((s) => s !== main);
  const change = main ? (
    <Popover label="Change workout" icon={<ChevronDown size={16} />}>
      {(close) => {
        const pick = (work) => () => {
          close();
          work();
        };
        return (
          <>
            {canChange(main, today) && (
              <>
                <Item label="Move to another day" onClick={pick(() => sports.onMove(main))} />
                <Item label="Skip today" onClick={pick(() => sports.sessions.remove(main.id))} />
                <hr />
              </>
            )}
            {(main.offered || canChange(main, today)) && <Item label="Choose from Library" onClick={pick(() => onSports(main.sport, main))} />}
            {main.offered && <Item label="Add to calendar" onClick={pick(() => sports.onSchedule(main.workout))} />}
            {!main.offered && sports.sessions.recordings(main).length > 0 && <Item label={CHOOSE} onClick={pick(() => sports.onPick(main))} />}
            {main.by && <Item label="Don’t count" onClick={pick(() => sports.sessions.notThis(main))} />}
            {!workout && <Item label="Add a ride" onClick={pick(onLibrary)} />}
          </>
        );
      }}
    </Popover>
  ) : (
    <Popover label={workout ? "Change workout" : "Choose a ride"} icon={<ChevronDown size={16} />}>
      {(close) => {
        const pick = (work) => () => {
          close();
          work();
        };
        const others = options();
        return (
          <>
            {original && <Item label={title(original)} note="Planned" value={span(original.durationMin)} onClick={pick(() => onUse(original))} />}
            {others.map(([note, w]) => (
              <Item key={w.id} label={title(w)} note={[note, w.brief].filter(Boolean).join(" · ")} value={span(w.durationMin)} onClick={pick(() => onUse(w))} />
            ))}
            {(original || others.length > 0) && <hr />}
            <Item label="Choose from Library" onClick={pick(onLibrary)} />
            {planned ? (
              <>
                <Item label="Move to another day" onClick={pick(onMove)} />
                <Item label="Skip today" onClick={pick(onSkip)} />
              </>
            ) : (
              workout && <Item label="Add to calendar" onClick={pick(onSchedule)} />
            )}
          </>
        );
      }}
    </Popover>
  );
  return (
    <>
      <Head title="Today">
        <Connected count={connected} issue={issue} onClick={() => open("devices")} />
      </Head>
      {notices}
      <div className="line today-top">
        <div className="grow">
          <p className="sub">
            {[onDay(today, { weekday: "long" }), main ? mainKicker : kicker, main ? doneText(main) : workout?.brief].filter(Boolean).join(" · ")}
          </p>
          <h2 className={"hero-name" + (main ? " session-head" : "")}>
            {main ? (
              <>
                <SportIcon sport={main.sport} size={30} /> {main.workout.name} {isChecked(main) && <Check size={26} strokeWidth={3} aria-label="done" />}
              </>
            ) : workout ? title(workout) : update ? UPDATE_HINT : rest ? (event ? "Event day" : ran ? "Done today" : noPlan ? "No plan" : "Rest day") : "Choose a ride"}
          </h2>
        </div>
        {!noPlan && change}
      </div>
      {main ? (
        <TodayRun desk s={main} {...sports} />
      ) : workout ? (
        <>
          <Facts workout={workout} ftp={ftp} large />
          <div className="today-chart">
            <PowerChart intervals={workout.intervals} ftp={ftp} />
          </div>
          <div className="line">
            <button type="button" className="btn go big" data-pad-first onClick={onStart}>
              <Play size={19} fill="currentColor" /> {done ? "Ride again" : "Start ride"}
            </button>
            {plex != null && <Toggle label="Open Plex" on={plex} onChange={onPlex} title="Opens Plex when the ride starts" />}
            {hint && (
              <span className="hint">
                {hint.text}{" "}
                <button type="button" className="link" onClick={hint.run}>
                  {hint.label}
                </button>
              </span>
            )}
          </div>
        </>
      ) : (
        <div className="line">
          {noPlan && (
            <button type="button" className="btn go big" data-pad-first onClick={onPlan}>
              Make a plan
            </button>
          )}
          {next && (
            <p className="sub">
              Next: {nextDay(next.key)} · {next.name}, {span(next.workout.durationMin)}
            </p>
          )}
          {rest && (
            <button type="button" className={"btn" + (noPlan ? " big" : "")} onClick={onRideAnyway}>
              {noPlan ? "Ride" : "Ride anyway"}
            </button>
          )}
        </div>
      )}
      {also.length > 0 && <TodaySessions label={workout || main ? "Also today" : "Today"} {...sports} list={also} />}
      {main && workout && <Others label={done ? "Done today" : "Ride today"} rows={[[workout.brief ?? "Ride", workout]]} onUse={onStart} />}
      {runNow.length > 0 && <Others label="Train now" rows={runNow} now={main.workout} onUse={onRunNow} />}
      {alternates.length > 0 && !main && <Others label="Alternates" rows={alternates} onUse={onUse} />}
      {trainNow.length > 0 && <Others label="Train now" rows={trainNow} now={workout} onUse={onTrainNow} />}
      <section className="this-week">
        <div className="line">
          <h2 className="grow">This week</h2>
          {!hasPlan && !noPlan && (
            <button type="button" className="btn" onClick={onPlan}>
              Make a plan
            </button>
          )}
          <button type="button" className="text-btn" onClick={() => open("calendar")}>
            Calendar <ChevronRight size={16} />
          </button>
        </div>
        <ol className="week-strip">
          {week.map(({ key, workout: ride, name, seconds, done, off, update, sports: all }) => {
            // Without a ride, the run has its place.
            const run = !ride && !name && !update && all[0];
            const w = run ? run.workout : ride;
            const others = run ? all.slice(1) : all;
            return (
            <li key={key}>
              <button
                type="button"
                aria-current={key === today ? "date" : undefined}
                style={{ borderColor: w ? ZONES[w.zone].color : undefined }}
                onClick={() => onDayOpen(key)}
              >
                <small>
                  {onDay(key, { weekday: "short" })} {+key.slice(8)}
                  {(run ? isChecked(run) : done) && <Check size={14} strokeWidth={3} aria-label="done" />}
                </small>
                {w || name ? (
                  <>
                    {w && <Bars intervals={w.intervals} />}
                    <span title={w ? w.name : name}>{run ? w.name : w ? title(w) : name}</span>
                    {run ? (
                      <small className="session-mini" data-state={run.state || undefined}>
                        <SportIcon sport={run.sport} size={14} /> {span(w.durationMin)}
                      </small>
                    ) : (
                      seconds != null && <small>{timeSpan(seconds)}</small>
                    )}
                  </>
                ) : others.length > 0 && !update ? null : (
                  <span className="sub">{update ? "Update Aero" : off ? "Paused" : hasPlan ? "Rest" : "–"}</span>
                )}
                {others.map((s) => (
                  <SessionLine key={s.id} s={s} show="time" />
                ))}
              </button>
            </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
