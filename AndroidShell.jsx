// Navigation and sheets for the Android app. The desktop keeps its own sidebar
// and dialogs, and its build drops this file.
import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, Bluetooth, Settings2, X } from "lucide-react";
import { useBack } from "./back.mjs";
import { haptic } from "./platform.mjs";
import { CalendarIcon, LibraryIcon, PlanIcon, ProgressIcon, ShipIcon, TodayIcon } from "./space/look.jsx";

const destinations = [
  { id: "today", label: "Today", icon: TodayIcon },
  { id: "library", label: "Library", icon: LibraryIcon },
  { id: "calendar", label: "Calendar", icon: CalendarIcon },
  { id: "planner", label: "Plan", icon: PlanIcon },
];
const LAST = {
  devices: { id: "devices", label: "Devices", icon: Bluetooth },
  progress: { id: "progress", label: "Progress", icon: ProgressIcon },
  ship: { id: "ship", label: "Ship", icon: ShipIcon },
};
/** The last tab is Devices, until the space game needs one. A runner has Progress there. Then
 * Devices opens from the pill at the top. */
export const lastTab = (sport, space) => (space ? "ship" : sport === "run" ? "progress" : "devices");
const inner = { profile: "Athlete profile", settings: "Settings", progress: "Progress", devices: "Devices" };

/** The on-screen keyboard takes a large part of the height, and no width. */
function useKeyboard() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let width = 0,
      tallest = 0;
    function measure() {
      if (window.innerWidth !== width) tallest = 0;
      width = window.innerWidth;
      tallest = Math.max(tallest, window.innerHeight);
      setOpen(window.innerHeight < tallest - 140);
    }
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return open;
}

/** A bottom bar in portrait. In landscape the same buttons form a side rail. */
export function NavBar({ active, last, onSelect, connected }) {
  const keyboard = useKeyboard();
  return (
    <nav className={"nav-bar" + (keyboard ? " nav-bar-covered" : "")} aria-label="Main">
      {[...destinations, LAST[last]].map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          data-pad-page={id}
          aria-current={active === id ? "page" : undefined}
          onClick={() => {
            haptic();
            onSelect(id);
          }}
        >
          <span className="nav-pill">
            <Icon size={22} strokeWidth={active === id ? 2.4 : 2} />
            {id === "devices" && connected > 0 && (
              <span className="nav-badge" aria-label={connected + " connected"}>
                {connected}
              </span>
            )}
          </span>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

/** `inside` is the name of a page within a tab, such as the editor of the plan. */
export function AppBar({ active, last, inside, profile, status, ready, onSelect, onUp }) {
  const title = inside || (active !== last && inner[active]);
  return (
    <header className="app-bar">
      {title && (
        <button className="icon-button -ml-3" aria-label="Back" onClick={onUp}>
          <ArrowLeft size={24} />
        </button>
      )}
      <h1 className="flex-1 truncate">
        {title || [...destinations, LAST[last]].find((d) => d.id === active).label}
      </h1>
      {active !== "devices" && !title && status && (
        <button className="status-pill" onClick={() => onSelect("devices")}>
          <span
            className={
              "w-2 h-2 rounded-full " + (ready ? "bg-emerald-400" : "bg-slate-400")
            }
          />
          {status}
        </button>
      )}
      {active === "profile" ? (
        <button
          className="icon-button -mr-3"
          aria-label="Settings"
          onClick={() => onSelect("settings")}
        >
          <Settings2 size={22} />
        </button>
      ) : (
        !title && (
          <button
            className="avatar"
            aria-label="Athlete profile"
            onClick={() => onSelect("profile")}
          >
            {profile.name.slice(0, 2).toUpperCase()}
          </button>
        )
      )}
    </header>
  );
}

/** Rises from the bottom in portrait and slides in from the side in landscape.
 * Back, a tap outside, the button, or a drag down closes it. */
let lastPress = 0;
if (typeof window !== "undefined")
  window.addEventListener("pointerdown", (e) => (lastPress = e.timeStamp), true);

/** Without onClose the rider has to pick one of the actions. A `firm` one only closes with
 * its buttons, not with a press beside it, a drag or the way back. */
export function Sheet({ label, onClose, firm, footer, children }) {
  const panel = useRef(null);
  const drag = useRef(null);
  const [opened] = useState(() => performance.now());
  useBack(!!onClose, () => firm || onClose());
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    panel.current.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);
  const move = (y) => {
    panel.current.style.transform = y ? `translateY(${y}px)` : "";
  };
  return (
    <div
      className="scrim"
      onClickCapture={(e) => {
        // "Hold to end" opens a sheet under the finger. Lifting it is not a tap.
        if (e.nativeEvent.pointerType === "touch" && lastPress < opened) e.stopPropagation();
      }}
      onClick={(e) => e.target === e.currentTarget && !firm && onClose?.()}
    >
      <div
        ref={panel}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
      >
        <div
          className="sheet-head"
          onPointerDown={(e) => {
            if (!onClose || firm || e.target.closest("button") || !matchMedia("(orientation: portrait)").matches)
              return;
            drag.current = e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (drag.current != null) move(Math.max(0, e.clientY - drag.current));
          }}
          onPointerUp={(e) => {
            const far = drag.current != null && e.clientY - drag.current > 90;
            drag.current = null;
            if (far) onClose();
            else move(0);
          }}
          onPointerCancel={() => {
            drag.current = null;
            move(0);
          }}
        >
          {!firm && <span className="sheet-handle" />}
          <h2>{label}</h2>
          {onClose && (
            <button className="icon-button -mr-2" aria-label={"Close " + label} onClick={onClose}>
              <X size={22} />
            </button>
          )}
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Asks for more rows shortly before the reader gets to the end of the list. */
export function MoreOnScroll({ onReach }) {
  const mark = useRef(null);
  useEffect(() => {
    const seen = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && onReach(),
      { rootMargin: "800px" },
    );
    seen.observe(mark.current);
    return () => seen.disconnect();
  }, []);
  return <div ref={mark} className="h-12" />;
}

