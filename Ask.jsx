// A yes-or-no question. The desktop asks it in the page, where a controller can answer it too.
// The phone has its own box for it. That one stops the page until the answer, so it is only for
// a question right after a tap.
import React, { useSyncExternalStore } from "react";
import { Sheet } from "./AndroidShell.jsx";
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
export const ask = async (question, yes) => (android ? confirm(question) : askInPage(question, yes));

/** The same while everything behind it goes on, also on the phone. */
export function askInPage(question, yes) {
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
  const lines = more.map((text) => (
    <p key={text} className="sub">
      {text}
    </p>
  ));
  if (android)
    return (
      <Sheet
        key={now.question}
        label={question}
        onClose={() => answer(false)}
        footer={<button onClick={() => answer(true)}>{now.yes}</button>}
      >
        {lines}
      </Sheet>
    );
  return (
    <Dialog key={now.question} label={question} onClose={() => answer(false)}>
      {lines}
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
