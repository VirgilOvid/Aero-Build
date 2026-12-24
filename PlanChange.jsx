// The question whether the plan may follow the rider's level: a line on Today, and a
// closer look at the rides that would change. adapt.mjs works out the changes.
import React from "react";
import { Sheet } from "./AndroidShell";
import { Dialog, Shape, title } from "./Desk.jsx";
import { shortDay } from "./MobileDialogs.jsx";
import { KINDS } from "./planner.mjs";

/** "Make threshold rides easier?" and "4 rides, same length". */
export function planQuestion({ kinds, changes }) {
  const easier = kinds.filter((k) => k.easier).length;
  const name = kinds.length === 1 ? KINDS[kinds[0].kind].replace(/^\w(?=[a-z])/, (c) => c.toLowerCase()) : "hard";
  return {
    ask: easier && easier < kinds.length ? "Adjust the plan?" : `Make ${name} rides ${easier ? "easier" : "harder"}?`,
    note: `${changes.length} ${changes.length === 1 ? "ride" : "rides"}, same length`,
  };
}

function Changes({ change, levels }) {
  return change.kinds.map(({ kind }) => (
    <React.Fragment key={kind}>
      <h3 className="change-kind">
        {KINDS[kind]} <small>Level {levels[kind]}</small>
      </h3>
      <ul className="changes">
        {change.changes
          .filter((c) => c.kind === kind)
          .map(({ day, from, to }) => (
            <li key={day}>
              <span>{shortDay(day)}</span>
              <span className="change-shapes" aria-label={`${title(from)}, then ${title(to)}`}>
                <Shape workout={from} /> → <Shape workout={to} />
              </span>
              <span aria-label={`Level ${from.level}, then ${to.level}`}>
                {from.level} → {to.level}
              </span>
            </li>
          ))}
      </ul>
    </React.Fragment>
  ));
}

export default function PlanChange({ desk, change, levels, onApply, onKeep, onClose }) {
  const { ask, note } = planQuestion(change);
  const body = (
    <>
      <p className={desk ? "sub" : "change-note"}>{note}. Other rides stay.</p>
      <Changes change={change} levels={levels} />
    </>
  );
  if (desk)
    return (
      <Dialog label={ask} onClose={onClose}>
        {body}
        <div className="line">
          <button type="button" className="btn go grow" onClick={onApply}>
            Change plan
          </button>
          <button type="button" className="btn" onClick={onKeep}>
            Keep as is
          </button>
        </div>
      </Dialog>
    );
  return (
    <Sheet
      label={ask}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onApply}>
            Change plan
          </button>
          <button type="button" className="quiet" onClick={onKeep}>
            Keep as is
          </button>
        </>
      }
    >
      {body}
    </Sheet>
  );
}
