// A paused plan (vacation, illness, injury) and long breaks: the dates, and what they do to the plan. timeoff.mjs
// has the rules.
import React, { useMemo, useState } from "react";
import { Sheet } from "./AndroidShell";
import { Dialog } from "./Desk.jsx";
import { DateRow, Segments } from "./Menu.jsx";
import { shortDay } from "./MobileDialogs.jsx";
import { addDaysStr, daysBetween } from "./planner.mjs";
import { pausedCount } from "./sports.mjs";
import { comeBack } from "./timeoff.mjs";

const LONGEST = 12 * 7;

/** What changes, one short line each. `others` are the runs and swims (pausedCount). */
export function effects({ weeks, dropped: rides, eased: easyRides, shorter, ill, easyDays, easier, ends, eventDate, others }) {
  const [dropped, eased] = [rides + (others?.dropped ?? 0), easyRides + (others?.eased ?? 0)];
  const kind = others ? "workout" : "ride";
  const lines = [
    weeks > 0 && `New end: ${shortDay(ends)}, ${weeks === 1 ? "a week" : weeks + " weeks"} later`,
    dropped > 0 && `${dropped} ${kind}${dropped === 1 ? "" : "s"} skipped${eventDate ? ", same event date" : ""}`,
    eased > 0 && `${ill ? "Short, easy" : "Easy"} ${kind}s for the first ${easyDays} days`,
    shorter > 0 && `${shorter === 1 ? "1 long ride" : shorter + " long rides"} shorter in the week after`,
    easier > 0 && `${easier === 1 ? "1 hard ride" : easier + " hard rides"} eased`,
  ].filter(Boolean);
  return lines.length ? lines : [`No ${kind}s change`];
}

/** `away` is a break that is over (daysAway). Without it, the rider chooses the days: of
 * a new time off, or of `current`, the one that isn't over yet. */
export default function TimeOff({ desk, away, current, first, today, plan, sessions, onApply, onRemove, onKeep, onClose }) {
  const start = current?.from ?? (first > today ? first : today);
  const [from, setFrom] = useState(away?.from ?? start);
  const [chosen, setTo] = useState(away?.to ?? current?.to);
  const [ill, setIll] = useState(!!(away ?? current)?.ill);
  const to = chosen ?? (from && addDaysStr(from, ill ? 2 : 6));
  const earliest = current && current.from < first ? current.from : first;
  const { eventDate } = plan.planMeta.config;
  const longest = from && addDaysStr(from, LONGEST - 1);
  const latest = eventDate && addDaysStr(eventDate, -1) < longest ? addDaysStr(eventDate, -1) : longest;
  const error = away
    ? ""
    : !from || !to
      ? "Choose the days."
      : from < earliest
        ? `Start on ${shortDay(earliest)} or later.`
        : to < from
          ? "The last day is before the first."
          : to > latest
            ? eventDate && latest < longest ? "The event is before that." : "12 weeks at most."
            : "";
  const result = useMemo(() => {
    if (error) return null;
    const { timeOff, config } = plan.planMeta;
    const next = comeBack({ ...plan, today, from, to, ill, instead: away ? away.instead : !!current });
    const sports = config.runDays?.length || config.swimDays?.length;
    return { ...next, others: sports ? pausedCount(sessions, timeOff, next.planMeta.timeOff) : null };
  }, [plan, sessions, today, from, to, ill, error]);
  const label = away ? "Adjust plan after the break?" : "Pause plan";
  const body = (
    <>
      {away && <p className={desk ? "sub" : "change-note"}>{daysBetween(away.from, away.to) + 1} days off</p>}
      <div className="menu-rows">
        <Segments
          label="Reason"
          value={ill}
          options={[
            [false, away ? "Break" : "Vacation"],
            [true, "Illness or injury"],
          ]}
          onChange={setIll}
        />
        {!away && (
          <>
            <DateRow label="First day" value={from} min={earliest} onChange={setFrom} />
            <DateRow label="Last day" value={to} min={from} max={latest} onChange={setTo} />
          </>
        )}
      </div>
      {result ? (
        <ul className="effects" aria-live="polite">
          {effects(result).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : (
        <p className="effects" role="alert">
          {error}
        </p>
      )}
    </>
  );
  const buttons = (
    <>
      <button type="button" className={desk ? "btn go grow" : undefined} disabled={!result} onClick={() => onApply(result)}>
        {away ? "Change plan" : current ? "Save" : "Pause plan"}
      </button>
      {(away || current) && (
        <button type="button" className={desk ? "btn" : "quiet"} onClick={away ? onKeep : onRemove}>
          {away ? "Keep as is" : current.from <= today ? "Resume plan" : "Remove"}
        </button>
      )}
    </>
  );
  return desk ? (
    <Dialog label={label} onClose={onClose}>
      {body}
      <div className="line">{buttons}</div>
    </Dialog>
  ) : (
    <Sheet label={label} onClose={onClose} footer={buttons}>
      {body}
    </Sheet>
  );
}
