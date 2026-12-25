// A yes-or-no question. The desktop asks it in the page, where a controller can answer it too.
// The phone has its own box for it.
import React, { useSyncExternalStore } from "react";
import { Dialog } from "./Desk.jsx";
import { android } from "./platform.mjs";

let asked = null;
const listeners = new Set();
function show(next) {
  asked = next;
  for (const heard of listeners) heard();
}
function subscribe(heard) {
  listeners.add(heard);
  return () => listeners.delete(heard);
}

/** Whether the rider says yes. `yes` is the button for it. An empty line ends the question,
 * and what follows is about it. */
export async function ask(question, yes) {
  if (android) return confirm(question);
  asked?.answer(false);
  return new Promise((answer) => show({ question, yes, answer }));
}

/** Changes on the page that leaving it would lose. */
export const unsaved = { now: false };
export const leaveUnsaved = async () => !unsaved.now || (await ask("Discard changes?", "Discard"));

export function Question() {
  const now = useSyncExternalStore(subscribe, () => asked);
  if (!now) return null;
  const [question, ...more] = now.question.split("\n\n");
  function answer(yes) {
    show(null);
    now.answer(yes);
  }
  return (
    <Dialog key={now.question} label={question} onClose={() => answer(false)}>
      {more.map((text) => (
        <p key={text} className="sub">
          {text}
        </p>
      ))}
      <div className="line answers">
        <button type="button" className="btn" data-pad-first onClick={() => answer(false)}>
          Cancel
        </button>
        <button type="button" className="btn go" onClick={() => answer(true)}>
          {now.yes}
        </button>
      </div>
    </Dialog>
  );
}
