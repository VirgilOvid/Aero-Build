// A button that goes on while it's held, first slowly. `end` stops it at a limit.
import { useEffect, useRef } from "react";

export function useHeld(step, end) {
  const timer = useRef(0);
  const latest = useRef(step);
  latest.current = step;
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  useEffect(() => {
    if (end) stop();
  }, [end]);
  function start(e) {
    if (e.button) return;
    stop();
    let count = 0;
    const next = () => {
      latest.current(count);
      timer.current = setTimeout(next, count++ ? 90 : 450);
    };
    next();
  }
  return {
    disabled: end,
    onPointerDown: start,
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onBlur: stop,
    // The keyboard and a controller click without a pointer.
    onClick: (e) => e.detail || latest.current(0),
  };
}
