// The bars of the ride screen. While riding they rest, so only the numbers and
// the workout stay. Any touch, mouse, key or controller input brings them back.
import { useCallback, useEffect, useRef, useState } from "react";

const REST = 4000;
const INPUT = ["pointermove", "pointerdown", "keydown", "wheel", "focusin"];

/** A finger brings the bars back before it is up, so its click can land on a button that
 * nobody saw. Such a click does nothing. */
export function heardBy(resting) {
  let touched;
  return {
    down: (e) => (touched = resting() ? e.target : undefined),
    clicked(e) {
      const control = e.target.closest("button, a, input, select");
      if (touched && e.detail && control && !control.contains(touched)) {
        e.preventDefault();
        e.stopPropagation();
      }
      touched = undefined;
    },
  };
}

/** "still" in their place, "over" the workout for a moment, or at "rest". `view` is the
 * window that they are in. */
export function useBars(riding, view = window) {
  const [awake, setAwake] = useState(true);
  const timer = useRef(0);
  const resting = useRef(false);
  const wake = useCallback(() => {
    clearTimeout(timer.current);
    resting.current = false;
    setAwake(true);
    timer.current = setTimeout(() => {
      resting.current = true;
      setAwake(false);
    }, REST);
  }, []);
  useEffect(() => {
    if (!riding) return;
    const { down, clicked } = heardBy(() => resting.current);
    // A mouse that lies still also reports a move when the page under it changes.
    const heard = (e) => {
      if (e.type === "pointerdown") down(e);
      if (e.type !== "pointermove" || e.movementX || e.movementY) wake();
    };
    wake();
    for (const kind of INPUT) view.addEventListener(kind, heard, { capture: true, passive: true });
    view.addEventListener("click", clicked, true);
    return () => {
      view.removeEventListener("click", clicked, true);
      clearTimeout(timer.current);
      for (const kind of INPUT) view.removeEventListener(kind, heard, { capture: true });
    };
  }, [riding, wake, view]);
  return [!riding ? "still" : awake ? "over" : "rest", wake];
}
