// Today on the desktop: one workout, and a menu to change it.
import React from "react";
import { Check, ChevronDown, ChevronRight, Play } from "lucide-react";
import { Bars, Connected, Facts, Head, Item, nextDay, onDay, Popover, span, title, Toggle } from "./Desk.jsx";
import { ZONES } from "./IntervalProfileChart";
import { PowerChart } from "./PowerChart.jsx";
import { SessionLine, TodaySessions } from "./Sessions.jsx";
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
  onMove,
  onSkip,
  onSchedule,
  onRideAnyway,
  onPlan,
  onDayOpen,
  open,
  sports, // The runs and swims of today: { list, today, profile, sessions, onMove }
}) {
  const change = (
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
            {[onDay(today, { weekday: "long" }), kicker, workout?.brief].filter(Boolean).join(" · ")}
          </p>
          <h2 className="hero-name">{workout ? title(workout) : update ? UPDATE_HINT : rest ? (event ? "Event day" : sports.list.length ? "No ride" : "Rest day") : "Choose a ride"}</h2>
        </div>
        {change}
      </div>
      {workout ? (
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
          {next && (
            <p className="sub">
              Next: {nextDay(next.key)} · {title(next.workout)}, {span(next.workout.durationMin)}
            </p>
          )}
          {rest && (
            <button type="button" className="btn" onClick={onRideAnyway}>
              Ride anyway
            </button>
          )}
        </div>
      )}
      {sports.list.length > 0 && <TodaySessions label={workout ? "Also today" : "Today"} {...sports} />}
      {alternates.length > 0 && <Others label="Alternates" rows={alternates} onUse={onUse} />}
      {trainNow.length > 0 && <Others label="Train now" rows={trainNow} now={workout} onUse={onTrainNow} />}
      <section className="this-week">
        <div className="line">
          <h2 className="grow">This week</h2>
          {!hasPlan && (
            <button type="button" className="btn" onClick={onPlan}>
              Make a plan
            </button>
          )}
          <button type="button" className="text-btn" onClick={() => open("calendar")}>
            Calendar <ChevronRight size={16} />
          </button>
        </div>
        <ol className="week-strip">
          {week.map(({ key, workout: w, name, minutes, done, off, update, sports: others }) => (
            <li key={key}>
              <button
                type="button"
                aria-current={key === today ? "date" : undefined}
                style={{ borderColor: w ? ZONES[w.zone].color : undefined }}
                onClick={() => onDayOpen(key)}
              >
                <small>
                  {onDay(key, { weekday: "short" })} {+key.slice(8)}
                  {done && <Check size={14} strokeWidth={3} aria-label="done" />}
                </small>
                {w || name ? (
                  <>
                    {w && <Bars intervals={w.intervals} />}
                    <span title={w ? w.name : name}>{w ? title(w) : name}</span>
                    {minutes != null && <small>{span(minutes)}</small>}
                  </>
                ) : others.length > 0 && !update ? null : (
                  <span className="sub">{update ? "Update Aero" : off ? "Paused" : hasPlan ? "Rest" : "–"}</span>
                )}
                {others.map((s) => (
                  <SessionLine key={s.id} s={s} show="time" />
                ))}
              </button>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
