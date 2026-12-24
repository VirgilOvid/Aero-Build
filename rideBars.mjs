// The bars of the ride screen. While riding they rest, so only the numbers and
// the workout stay. Any touch, mouse, key or controller input brings them back.
import { useCallback, useEffect, useRef, useState } from "react";

const REST = 4000;
const INPUT = ["pointermove", "pointerdown", "keydown", "wheel", "focusin"];

/** "still" in their place, "over" the workout for a moment, or at "rest". */
export function useBars(riding) {
  const [awake, setAwake] = useState(true);
  const timer = useRef(0);
  const wake = useCallback(() => {
    clearTimeout(timer.current);
    setAwake(true);
    timer.current = setTimeout(() => setAwake(false), REST);
  }, []);
  useEffect(() => {
    if (!riding) return;
    // A mouse that lies still also reports a move when the page under it changes.
    const heard = (e) => {
      if (e.type !== "pointermove" || e.movementX || e.movementY) wake();
    };
    wake();
    for (const kind of INPUT) window.addEventListener(kind, heard, { capture: true, passive: true });
    return () => {
      clearTimeout(timer.current);
      for (const kind of INPUT) window.removeEventListener(kind, heard, { capture: true });
    };
  }, [riding, wake]);
  return [!riding ? "still" : awake ? "over" : "rest", wake];
}
