// Asks how the rider feels before a workout opens. One tap is enough. Tired
// riders get easier ways to ride, and the answer is saved with the ride.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, BatteryLow, Frown, Meh, RefreshCw, Smile } from "lucide-react";
import { Sheet } from "./AndroidShell";
import { Dialog, span, title } from "./Desk.jsx";
import { Row } from "./Menu.jsx";
import { HEALTH, healthOf } from "./health.mjs";
import { haptic, android } from "./platform.mjs";
import { coaches } from "./Providers";
import { coachQuery, isTest, libraryId } from "./search.mjs";
import { workoutKcal } from "./training.mjs";

const answers = [
  ["great", "Great", Smile],
  ["okay", "Okay", Meh],
  ["tired", "Tired", Frown],
  ["exhausted", "Exhausted", BatteryLow],
];
/** Percent of the planned power. */
const lighter = { tired: 90, exhausted: 80 };
const label = "Feeling today?";

const Frame = ({ onClose, children }) =>
  android ? (
    <Sheet label={label} onClose={onClose}>
      {children}
    </Sheet>
  ) : (
    <Dialog label={label} onClose={onClose}>
      {children}
    </Dialog>
  );

const facts = (w, ftp) => `${w.durationMin} min • ${workoutKcal(w, ftp)} kcal`;

/** `coach` is the connected AI provider, or nothing. `suggest` finds a workout
 * for a query, `relief` an easy ride for a day when the hard one can move, and `onStart`
 * gets the feeling and what changes in the session. */
export default function StartSurvey({ session, ftp, coach, suggest, relief, onStart, onClose }) {
  const { workout } = session;
  const same = (found) => libraryId(found.id) === libraryId(workout.id);
  const [feeling, setFeeling] = useState("");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState("");
  const [idea, setIdea] = useState(null);
  // What the note says about the rider's health: "doctor", "rest" or nothing. No ride is
  // offered until the note changes.
  const [unwell, setUnwell] = useState("");
  const question = useRef(null);
  const end = useRef(null);
  useEffect(() => () => question.current?.abort(), []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [status, idea, unwell]);
  const test = workout.isRampTest || isTest(workout);
  const rest = useMemo(() => {
    const found = feeling && relief(feeling);
    return found?.moves ? found : null;
  }, [feeling]);
  const easier = useMemo(() => {
    const found = feeling && suggest(coachQuery(`tired, up to ${workout.durationMin} min`));
    return found && !same(found) && found.tss < workout.tss ? found : null;
  }, [feeling]);

  /** Whether the note allows a ride. One that the rider wrote but didn't send counts too. */
  function allowed() {
    const health = healthOf(note);
    if (health) warn(health);
    return !health;
  }
  const start = (...how) => allowed() && onStart(...how);
  function warn(health) {
    question.current?.abort();
    setStatus("");
    setIdea(null);
    setUnwell(health);
  }
  function choose(id) {
    haptic();
    // A recovery ride is easy enough.
    if (!lighter[id] || workout.zone === 1) return start(id);
    setFeeling(id);
  }
  async function ask() {
    const text = note.trim();
    if (!text) return;
    question.current?.abort();
    let query = coachQuery(text);
    // This needs no AI, and nobody else has to read it.
    if (query.health) return warn(query.health);
    const request = new AbortController();
    question.current = request;
    setIdea(null);
    setStatus("Asking " + coaches[coach.provider] + "…");
    let answer = "";
    try {
      query = coachQuery(text, await coach.ask(text, request.signal));
    } catch (e) {
      answer = e.message.replace(/^Coach • /, "");
    }
    if (request.signal.aborted) return;
    question.current = null;
    if (query.health) return warn(query.health);
    const found = suggest(query);
    setIdea(found && !same(found) ? { workout: found, tired: query.tired } : null);
    setStatus(answer || (!found ? "No workout fits that." : same(found) ? "This workout fits." : ""));
  }

  const scaled = Math.round(((session.scale || 100) * (lighter[feeling] || 100)) / 100);
  return (
    <Frame onClose={onClose}>
      <p className="menu-note">
        {[title(workout), workout.brief, span(workout.durationMin)].filter(Boolean).join(" • ")}
      </p>
      {!unwell && (
        <div className="feelings" role="group" aria-label={label}>
          {answers.map(([id, name, Icon]) => (
            <button key={id} type="button" aria-pressed={feeling === id} onClick={() => choose(id)}>
              <Icon size={28} />
              {name}
            </button>
          ))}
        </div>
      )}
      {feeling && !unwell && (
        <div className="menu-rows">
          {!test && <Row label={`Ride at ${scaled}%`} onClick={() => start(feeling, { scale: scaled })} />}
          {rest && (
            <Row
              workout={rest.easy}
              label={rest.label}
              note={`${title(rest.easy)} • ${rest.easy.durationMin} min`}
              onClick={() => {
                if (!allowed()) return;
                rest.run();
                onStart(feeling, { workout: rest.easy, scale: 100 });
              }}
            />
          )}
          {!rest && easier && (
            <Row workout={easier} label={title(easier)} note={"Easier • " + facts(easier, ftp)} onClick={() => start(feeling, { workout: easier, scale: 100 })} />
          )}
          <Row
            label={test ? "Test anyway" : "Ride as planned"}
            note={test ? "Best done fresh" : ""}
            onClick={() => start(feeling)}
          />
        </div>
      )}
      {coach && (
        <div className="menu-rows" ref={end}>
          <form
            className="ask"
            onSubmit={(e) => {
              e.preventDefault();
              // Closes the on-screen keyboard, which would cover the answer.
              document.activeElement?.blur();
              ask();
            }}
          >
            <input
              value={note}
              aria-label="Note to the coach"
              maxLength={800}
              enterKeyHint="send"
              placeholder="Or a note to the coach…"
              onChange={(e) => {
                setNote(e.target.value);
                setUnwell("");
              }}
            />
            <button className="round-button" aria-label="Ask" disabled={!note.trim()}>
              {status.startsWith("Asking") ? <RefreshCw size={20} className="animate-spin" /> : <ArrowUp size={20} />}
            </button>
          </form>
          {status && (
            <p role="status" className="menu-status">
              {status}
            </p>
          )}
          {unwell && (
            <p role="alert" className="plan-warning">
              {HEALTH[unwell]}
            </p>
          )}
          {idea && (
            <Row
              workout={idea.workout}
              label={title(idea.workout)}
              note={"Suggested • " + facts(idea.workout, ftp)}
              onClick={() => start(feeling || (idea.tired ? "tired" : ""), { workout: idea.workout, scale: 100 })}
            />
          )}
        </div>
      )}
      {unwell ? (
        <button type="button" className="quiet-button" onClick={onClose}>
          Not today
        </button>
      ) : (
        !feeling && (
          <button type="button" className="quiet-button" onClick={() => start("")}>
            Skip
          </button>
        )
      )}
    </Frame>
  );
}

const felt = Object.fromEntries(answers.map(([id, name]) => [id, "Felt " + name.toLowerCase()]));
/** For the ride history. Empty when the rider skipped the question. */
export const feltText = (log) => felt[log.feeling] || "";
