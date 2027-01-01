// The runs and swims of the Library, for both builds. Each card has one workout, and its
// length is the athlete's. offers.mjs has the list.
import React, { useState } from "react";
import { CalendarPlus } from "lucide-react";
import { SportIcon } from "./ActivityTotals.jsx";
import { Connected, Dialog, Head, longDay, onDay, shortDay, span } from "./Desk.jsx";
import { ZONES } from "./IntervalProfileChart";
import { LengthSteps, Row } from "./Menu.jsx";
import { offersOf, otherLength } from "./offers.mjs";
import { inBrief, PaceChart, Plan } from "./Sessions.jsx";
import { sportWorkout } from "./sports.mjs";
import { distance } from "./totals.mjs";

const SPORTS = [
  ["ride", "Ride", "indoor"],
  ["run", "Run", "run"],
  ["swim", "Swim", "swim"],
];
/** What the Library shows */
export const SportTabs = ({ value, onChange }) => (
  <div className="segments sport-tabs" role="group" aria-label="Sport">
    {SPORTS.map(([id, name, icon]) => (
      <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
        <SportIcon sport={icon} size={18} /> {name}
      </button>
    ))}
  </div>
);

const TODAY = { run: "Run today", swim: "Swim today" };

function useLength(first, { recent, profile }) {
  const [id, setId] = useState(first);
  const workout = sportWorkout(id, profile);
  const to = (way) => {
    const next = otherLength(id, way, { recent, paces: profile });
    return next && (() => setId(next));
  };
  return [workout, <LengthSteps key="length" text={span(workout.durationMin)} less={to(-1)} more={to(1)} />];
}

function PhoneCard({ first, addTo, onAdd, onSchedule, ...rest }) {
  const [workout, length] = useLength(first, rest);
  const { profile } = rest;
  const far = workout.sport === "run" ? distance(workout.far, profile.imperial, "run")?.join(" ") : null;
  return (
    <article className="workout-card">
      <div className="card-head">
        <h3 className="session-head">
          <SportIcon sport={workout.sport} size={20} /> {workout.name}
        </h3>
        {length}
      </div>
      <p className="menu-note">
        <i className="zone-dot" style={{ background: ZONES[workout.zone].color }} />
        {[inBrief({ workout }, profile).split(" • ")[1], far].filter(Boolean).join(" • ")}
      </p>
      <PaceChart workout={workout} profile={profile} height={112} />
      <div className="card-actions">
        <button type="button" onClick={() => onAdd(workout)}>
          {addTo ? "Add to " + shortDay(addTo) : TODAY[workout.sport]}
        </button>
        {!addTo && (
          <button type="button" className="round-button" aria-label={"Schedule " + workout.name} onClick={() => onSchedule(workout)}>
            <CalendarPlus size={20} />
          </button>
        )}
      </div>
    </article>
  );
}

function DeskDetails({ first, addTo, onAdd, onSchedule, onClose, ...rest }) {
  const [workout, length] = useLength(first, rest);
  return (
    <Dialog label={workout.name} onClose={onClose}>
      <div className="line">{length}</div>
      <Plan workout={workout} profile={rest.profile} />
      <div className="line">
        <button type="button" className="btn go grow" data-pad-first onClick={() => onAdd(workout)}>
          {addTo ? "Add to " + onDay(addTo, { weekday: "long" }) : TODAY[workout.sport]}
        </button>
        {!addTo && (
          <button type="button" className="btn" onClick={() => onSchedule(workout)}>
            Schedule
          </button>
        )}
      </div>
    </Dialog>
  );
}

/** `recent` is how much the athlete does of this sport (recentSport), if that is known. With
 * `addTo`, the workout is for that day. */
export function SportLibrary({ desk, tabs, connected, issue, open: openPage, sport, onCancelAdd, ...rest }) {
  const { addTo, profile, recent } = rest;
  const [open, setOpen] = useState("");
  const list = offersOf(sport, { recent, paces: profile });
  const close = (work) => (workout) => {
    setOpen("");
    work(workout);
  };
  if (!desk)
    return (
      <>
        {addTo && (
          <div className="menu-rows">
            <Row label={"Add to " + shortDay(addTo)}>
              <button type="button" className="menu-action" onClick={onCancelAdd}>
                Cancel
              </button>
            </Row>
          </div>
        )}
        <div className="workout-cards">
          {list.map((id) => (
            <PhoneCard key={id} first={id} {...rest} />
          ))}
        </div>
      </>
    );
  return (
    <>
      <Head title="Library">
        {tabs}
        <Connected count={connected} issue={issue} onClick={() => openPage("devices")} />
      </Head>
      {addTo && (
        <div className="notice">
          <span className="grow">Choose a {sport} for {longDay(addTo)}</span>
          <button type="button" className="btn" onClick={onCancelAdd}>
            Cancel
          </button>
        </div>
      )}
      <div className="cards" data-pad-grid>
        {list.map((id, i) => {
          const workout = sportWorkout(id, profile);
          return (
            <button key={id} type="button" className="card" data-pad-first={!i || undefined} onClick={() => setOpen(id)}>
              <b>{workout.name}</b>
              <small>{inBrief({ workout }, profile).replace(" • ", " · ")}</small>
              <PaceChart workout={workout} profile={profile} height={76} />
            </button>
          );
        })}
      </div>
      {open && <DeskDetails first={open} {...rest} onAdd={close(rest.onAdd)} onSchedule={close(rest.onSchedule)} onClose={() => setOpen("")} />}
    </>
  );
}
