// A run or a swim of the plan: its picture, its steps, and what can be done with it. The
// pieces that both builds share, and the two frames around them.
import React, { useState } from "react";
import { Check, ChevronRight, MoreHorizontal } from "lucide-react";
import { SportIcon } from "./ActivityTotals.jsx";
import { Sheet } from "./AndroidShell";
import { Bars, Dialog, Item, longDay, Numbers, Popover, shortDay, span } from "./Desk.jsx";
import { Field, Row } from "./Menu.jsx";
import { minuteSteps } from "./scale.mjs";
import { isChecked } from "./sessions.mjs";
import { aimOf, linesOf, paceText, shownPace, SPORTS } from "./sports.mjs";
import { distance, unitOf } from "./totals.mjs";
import "./sessions.css";

const from = (share) => share * 100 + "%";

/** The bars of a workout with the pace of its main parts on the left. */
export function PaceChart({ workout, profile, height = 130 }) {
  const { sport, steps, intervals } = workout;
  const own = sport === "run" ? profile.runPace : profile.swimPace;
  const top = Math.max(118, ...intervals.map((b) => b.pctFtp + 6));
  const minutes = steps.reduce((n, s) => n + s.sec, 0) / 60;
  const [seconds] = shownPace(sport, own || 0, profile.imperial);
  // The first step and the sets, if both labels have room.
  const marks = [steps[0], steps.find((s) => s.set)].filter((s, i, all) => s && s.pace <= 1.1 && !s.feel && (!i || ((s.effort - all[0].effort) / top) * (height - 20) > 11));
  return (
    <div className="power-chart pace-chart" style={{ height }}>
      <div className="power-watts">
        {own > 0 && marks.map((s) => (
          <span key={s.name} style={{ bottom: from(s.effort / top) }}>
            {paceText(seconds, s.pace)}
          </span>
        ))}
      </div>
      <div className="power-plot">
        <Bars intervals={intervals} top={top} />
      </div>
      <div className="power-time">
        {minuteSteps(minutes, 250).map((m) => (
          <span key={m} style={{ left: from(m / minutes) }}>
            {span(m)}
          </span>
        ))}
      </div>
    </div>
  );
}

const far = ({ sport, far }, imperial) =>
  far ? (sport === "swim" ? [far.toLocaleString(), imperial ? "yd" : "m"] : distance(far, imperial, "run")) : null;

/** What to do, step by step */
function Steps({ workout, profile }) {
  return (
    <ul className="session-steps">
      {linesOf(workout, profile).map((line, i) => (
        <li key={i}>
          <span>{line.name}</span>
          <b>{line.size}</b>
          <span>{line.aim}</span>
          {line.rest && <small>{line.rest}</small>}
        </li>
      ))}
    </ul>
  );
}

const planned = (workout, imperial) => [[workout.durationMin, "min"], far(workout, imperial), [workout.tss, "TSS"]].filter(Boolean);
export const Plan = ({ workout, profile }) => (
  <>
    <PaceChart workout={workout} profile={profile} />
    <Numbers rows={planned(workout, profile.imperial)} />
    <Steps workout={workout} profile={profile} />
  </>
);

/** "45 min • 4:40–4:50 /km": the length and the pace of the main part */
export function inBrief({ workout }, profile) {
  return [span(workout.durationMin), aimOf(workout.sport, workout.main, profile)].join(" • ");
}
/** What was done of it, as "38 of 45 min" */
export const doneText = (s) =>
  s.by || s.took ? `${Math.round(s.seconds / 60)} of ${s.workout.durationMin} min` : s.done ? "Done" : s.state === "missed" ? "Not done" : "";
const actual = (s, imperial) => [
  [Math.round(s.seconds / 60), "min"],
  distance(s.meters, imperial, s.sport),
  s.tss != null && [Math.round(s.tss), "TSS"],
].filter(Boolean);

/** How far and how long it was without a recording: as planned, until the athlete changes it.
 * The distance follows the time, so it goes first: nothing changes below the cursor. */
function Did({ s, imperial, sessions }) {
  const [unit, length] = unitOf(s.sport, imperial);
  const whole = s.sport === "swim";
  return (
    <div className="menu-rows session-did">
      <Field
        label="Distance"
        unit={unit}
        min={whole ? 25 : 0.1}
        max={whole ? 30000 : 300}
        step={whole ? 1 : 0.1}
        value={s.meters ? +(s.meters / length).toFixed(whole ? 0 : 1) : null}
        onChange={(far) => sessions.enter(s.id, { went: Math.round(far * length) })}
      />
      <Field label="Time" unit="min" min={1} max={1440} value={Math.round(s.seconds / 60)} onChange={(min) => sessions.enter(s.id, { took: min * 60 })} />
    </div>
  );
}
const byHand = (s) => !!s.done && !s.by;

/** Moves or removes one that is still to come. */
export const canChange = (s, today) => !s.by && !s.done && s.day >= today;

/** Which recording is this one? `desk` or on the phone. */
export function Recordings({ desk, s, imperial, sessions, onChoose, onClose }) {
  const Frame = desk ? Dialog : Sheet;
  const Line = desk ? Item : Row;
  return (
    <Frame label={CHOOSE} onClose={onClose}>
      <p className={desk ? "sub" : "menu-note"}>{[s.workout.name, shortDay(s.day), span(s.workout.durationMin)].join(" · ")}</p>
      <div className={desk ? "session-recordings" : "menu-rows"}>
        {sessions.recordings(s).map((a) => {
          const other = sessions.byActivity.get(String(a.id));
          const length = distance(a.meters, imperial, s.sport)?.join(" ");
          return (
            <Line
              key={a.id}
              label={a.name || SPORTS[s.sport]}
              note={[shortDay(a.day), length, other && "Counts as " + other.workout.name].filter(Boolean).join(" · ")}
              value={span(Math.round(a.seconds / 60))}
              onClick={() => onChoose(a)}
            />
          );
        })}
      </div>
    </Frame>
  );
}
export const CHOOSE = "Choose recording";

/** In the panel of a day on the desktop. Another one on that day is one line until a click. */
export function DeskSession({ s, first, today, profile, sessions, onMove, onPick }) {
  const [open, setOpen] = useState(first);
  const { workout } = s;
  const head = (
    <>
      <SportIcon sport={s.sport} size={18} /> <span className="grow">{workout.name}</span>
      {isChecked(s) && <Check size={18} strokeWidth={3} aria-label="done" />}
    </>
  );
  if (!open)
    return (
      <button type="button" className="session session-line" onClick={() => setOpen(true)}>
        {head}
        <small>{doneText(s) || span(workout.durationMin)}</small>
        <ChevronRight size={16} />
      </button>
    );
  return (
    <div className="session">
      <div className="line">
        <h2 className="session-head grow">{head}</h2>
        {s.by && (
          <Popover name={"More about " + workout.name} label="" icon={<MoreHorizontal size={18} />}>
            {(close) => (
              <>
                {sessions.recordings(s).length > 0 && (
                  <Item
                    label={CHOOSE}
                    onClick={() => {
                      close();
                      onPick(s);
                    }}
                  />
                )}
                <Item
                  label="Don’t count"
                  onClick={() => {
                    close();
                    sessions.notThis(s);
                  }}
                />
              </>
            )}
          </Popover>
        )}
      </div>
      {s.by ? (
        <>
          <Numbers rows={actual(s, profile.imperial)} />
          <small>{["Planned " + span(workout.durationMin), s.on && "Done " + shortDay(s.on)].filter(Boolean).join(" · ")}</small>
        </>
      ) : (
        <>
          {byHand(s) && <Did s={s} imperial={profile.imperial} sessions={sessions} />}
          <Plan workout={workout} profile={profile} />
        </>
      )}
      {!s.by && <SessionButtons s={s} today={today} sessions={sessions} onMove={onMove} onPick={onPick} />}
    </div>
  );
}

function SessionButtons({ s, today, sessions, onMove, onPick }) {
  return (
    <div className="line">
      {s.day <= today && (
        <button type="button" className={s.done ? "btn" : "btn go"} onClick={() => sessions.check(s.id, !s.done)}>
          {s.done ? "Undo" : "Mark as done"}
        </button>
      )}
      {sessions.recordings(s).length > 0 && (
        <button type="button" className="btn" onClick={() => onPick(s)}>
          {CHOOSE}
        </button>
      )}
      {canChange(s, today) && (
        <>
          <button type="button" className="btn" onClick={() => onMove(s)}>
            Move
          </button>
          <button type="button" className="btn" onClick={() => sessions.remove(s.id)}>
            Remove
          </button>
        </>
      )}
    </div>
  );
}

/** One of today, from the desktop's Today */
export function SessionDialog({ s, today, profile, sessions, onMove, onPick, onClose }) {
  return (
    <Dialog label={`${SPORTS[s.sport]} · ${s.workout.name}`} onClose={onClose}>
      <p className="sub">{longDay(s.day)}</p>
      {s.by && <Numbers large rows={actual(s, profile.imperial)} />}
      {byHand(s) && <Did s={s} imperial={profile.imperial} sessions={sessions} />}
      <Plan workout={s.workout} profile={profile} />
      {!s.by && <SessionButtons s={s} today={today} sessions={sessions} onMove={onMove} onPick={onPick} />}
    </Dialog>
  );
}

/** The run of today, where the ride would be. Both builds have it. */
export function TodayRun({ desk, s, today, profile, sessions, children }) {
  return (
    <>
      {byHand(s) ? (
        <Did s={s} imperial={profile.imperial} sessions={sessions} />
      ) : (
        <Numbers large rows={s.by ? actual(s, profile.imperial) : planned(s.workout, profile.imperial)} />
      )}
      <PaceChart workout={s.workout} profile={profile} height={desk ? 200 : 150} />
      <Steps workout={s.workout} profile={profile} />
      {(!s.by || children) && (
        <div className={desk ? "line" : "today-actions"}>
          {!s.by && (
            <button
              type="button"
              className={desk ? (s.done ? "btn big" : "btn go big") : "today-start" + (s.done ? " quiet" : "")}
              data-pad-first
              // A suggestion is only on the calendar once it's done.
              onClick={() => (s.offered ? sessions.add(s.day, s.workout.id, true) : sessions.check(s.id, !s.done))}
            >
              {!s.done && <Check size={20} strokeWidth={3} />} {s.done ? "Undo" : "Mark as done"}
            </button>
          )}
          {children}
        </div>
      )}
    </>
  );
}

/** The runs and swims of today on the desktop's Today */
export function TodaySessions({ list, label, today, profile, sessions, onMove, onPick }) {
  const [open, setOpen] = useState("");
  const shown = list.find((s) => s.id === open);
  const leave = (work) => (s) => {
    setOpen("");
    work(s);
  };
  return (
    <>
      <section className="others today-sessions">
        <h2>{label}</h2>
        <div>
          {list.map((s) => (
            <div key={s.id}>
              <button type="button" onClick={() => setOpen(s.id)}>
                <Bars intervals={s.workout.intervals} />
                <span className="grow">
                  <b>
                    <SportIcon sport={s.sport} size={16} /> {s.workout.name}
                  </b>
                  <small>{doneText(s) || inBrief(s, profile).replace(" • ", " · ")}</small>
                </span>
              </button>
              <button
                type="button"
                className="session-check"
                aria-label={"Done: " + s.workout.name}
                aria-pressed={!!(s.by || s.done)}
                disabled={!!s.by}
                onClick={() => sessions.check(s.id, !s.done)}
              >
                <Check size={18} strokeWidth={3} />
              </button>
            </div>
          ))}
        </div>
      </section>
      {shown && (
        <SessionDialog
          s={shown}
          today={today}
          profile={profile}
          sessions={sessions}
          onClose={() => setOpen("")}
          onMove={leave(onMove)}
          onPick={leave(onPick)}
        />
      )}
    </>
  );
}

/** On the phone: a row for each, which opens its sheet. */
export function SessionRows({ list, today, profile, sessions, onMove, onPick }) {
  const [open, setOpen] = useState("");
  const s = list.find((one) => one.id === open);
  const close = () => setOpen("");
  return (
    <>
      {list.map((one) => (
        <button key={one.id} type="button" className="menu-row" onClick={() => setOpen(one.id)}>
          <span className="shape session-shape">
            <Bars intervals={one.workout.intervals} />
          </span>
          <span className="menu-text">
            <span className="menu-label session-head">
              <SportIcon sport={one.sport} size={17} /> {one.workout.name}
            </span>
            <span className="menu-note">{doneText(one) || inBrief(one, profile)}</span>
          </span>
          {isChecked(one) ? <Check size={20} strokeWidth={3} className="session-done" /> : <ChevronRight size={18} className="menu-more" />}
        </button>
      ))}
      {s && (
        <Sheet
          label={s.workout.name}
          onClose={close}
          footer={
            !s.by && !s.done && s.day <= today && (
              <button onClick={() => sessions.check(s.id, true)}>Mark as done</button>
            )
          }
        >
          <p className="menu-note">{[SPORTS[s.sport], shortDay(s.day), doneText(s)].filter(Boolean).join(" • ")}</p>
          {s.by && <Numbers rows={actual(s, profile.imperial)} />}
          {byHand(s) && <Did s={s} imperial={profile.imperial} sessions={sessions} />}
          <Plan workout={s.workout} profile={profile} />
          <div className="menu-rows">
            {byHand(s) && <Row label="Undo" onClick={() => sessions.check(s.id, false)} />}
            {sessions.recordings(s).length > 0 && (
              <Row
                label={CHOOSE}
                onClick={() => {
                  close();
                  onPick(s);
                }}
              />
            )}
            {s.by && (
              <Row
                label="Don’t count"
                onClick={() => {
                  close();
                  sessions.notThis(s);
                }}
              />
            )}
            {canChange(s, today) && (
              <>
                <Row
                  label="Move"
                  onClick={() => {
                    close();
                    onMove(s);
                  }}
                />
                <Row
                  label="Remove"
                  tone="danger"
                  onClick={() => {
                    close();
                    sessions.remove(s.id);
                  }}
                />
              </>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}

/** A line in a day of the calendar, with the "time", the name, or "both" */
export const SessionLine = ({ s, show }) => (
  <small className="session-mini" data-state={s.state || undefined}>
    <SportIcon sport={s.sport} size={14} />
    <span>{[show !== "time" && s.workout.name, show !== "name" && span(s.workout.durationMin)].filter(Boolean).join(" · ")}</span>
    {isChecked(s) && <Check size={13} strokeWidth={3} />}
  </small>
);
export const sessionLabel = (s) => [SPORTS[s.sport].toLowerCase(), s.workout.name, s.state].filter(Boolean).join(" ");
