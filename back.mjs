// The Android back button. The newest open screen or sheet takes the press.
// mobile/install.ts leaves the app when nothing here does.
import { useLayoutEffect, useRef } from "react";

const handlers = [];

/** The menu whose list is open (select.css), where the browser draws such lists. */
const openList = () =>
  typeof CSS !== "undefined" &&
  CSS.supports("selector(select:open)") &&
  document.querySelector("select:open");

export function pressBack() {
  const list = openList();
  if (list) {
    // Nothing closes it directly, but only one popover can be open.
    const other = document.body.appendChild(document.createElement("div"));
    other.popover = "auto";
    other.showPopover();
    other.remove();
    list.focus({ preventScroll: true });
    return true;
  }
  handlers.at(-1)?.current();
  return handlers.length > 0;
}
if (typeof window !== "undefined")
  window.addEventListener("aero:back", (e) => {
    if (pressBack()) e.preventDefault();
  });

/** `below` is for a tab: what opens together with it still goes first. */
export function useBack(active, onBack, below = false) {
  const handler = useRef(onBack);
  handler.current = onBack;
  // Ready before the screen shows. Otherwise a quick press reaches the one behind.
  useLayoutEffect(() => {
    if (!active) return;
    if (below) handlers.unshift(handler);
    else handlers.push(handler);
    return () => {
      handlers.splice(handlers.indexOf(handler), 1);
    };
  }, [active]);
}
