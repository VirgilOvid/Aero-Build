// What the desktop screens share: the menu, the page head, small menus that open
// from a button, charts without an axis, and the names of workouts.
import React, { useEffect, useId, useRef, useState } from "react";
import { Bluetooth, BookOpen, CalendarDays, ChartNoAxesColumn, ChevronDown, Maximize2, Minimize2, Minus, Sun, TrendingUp, Users, X, Zap } from "lucide-react";
import { useBack } from "./back.mjs";
import { ZONES } from "./IntervalProfileChart";
import { own } from "./own.mjs";
import { Art } from "./space/Art.jsx";
import { CalendarIcon, LibraryIcon, PlanIcon, ProgressIcon, ShipIcon, TodayIcon } from "./space/look.jsx";
import { useSpaceOn } from "./space/on.jsx";
import { daysBetween } from "./planner.mjs";
import { dayKey, workoutKcal } from "./training.mjs";

/** "Sweet Spot 3x12min (60min)" as "Sweet Spot 3×12". The length is always beside it. */
export const title = (w) =>
  w.name
    .replace(/ *\(\d+ ?min\)$/, "")
    .replace(/(\d) ?x ?(\d+)(?: ?(min|s)\b|\b)/g, (_, sets, length, unit) => `${sets}×${length}${unit === "s" ? " s" : ""}`);
/** What a workout is, its time and its calories in one line. A phone's row has room for two. */
export const inShort = (w, ftp, wide) =>
  [w.brief, span(w.durationMin), (wide || !w.brief) && workoutKcal(w, ftp) + " kcal"].filter(Boolean).join(" • ");
/** Minutes as "45 min" or "1 h 30". */
export const span = (minutes) => {
  const m = Math.round(minutes);
  return m < 60 ? m + " min" : Math.floor(m / 60) + " h" + (m % 60 ? " " + String(m % 60).padStart(2, "0") : "");
};
const at = (key) => new Date(key + "T12:00:00");
export const onDay = (key, options) => at(key).toLocaleDateString(undefined, options);
/** A day of the next week by its name alone. */
export const nextDay = (key) => (daysBetween(dayKey(), key) < 7 ? onDay(key, { weekday: "long" }) : shortDay(key));
export const longDay = (key) => onDay(key, { weekday: "long", month: "long", day: "numeric" });
export const shortDay = (key) => onDay(key, { weekday: "short", month: "short", day: "numeric" });

/** Kept on this computer only, such as the calendar view that was open last. */
export function useRemembered(key, first) {
  const [value, set] = useState(() => {
    try {
      return JSON.parse(own.getItem("aero:" + key)) ?? first;
    } catch {
      return first;
    }
  });
  return [
    value,
    (next, keep = true) => {
      set(next);
      try {
        if (keep) own.setItem("aero:" + key, JSON.stringify(next));
      } catch {}
    },
  ];
}

const pages = [
  ["today", "Today", Sun],
  ["calendar", "Calendar", CalendarDays],
  ["planner", "Plan", ChartNoAxesColumn],
  ["progress", "Progress", TrendingUp],
  ["library", "Library", BookOpen],
  ["devices", "Devices", Bluetooth],
];
const spacePages = [
  ["today", "Today", TodayIcon],
  ["calendar", "Calendar", CalendarIcon],
  ["planner", "Plan", PlanIcon],
  ["progress", "Progress", ProgressIcon],
  ["library", "Library", LibraryIcon],
  ["ship", "Ship", ShipIcon],
  ["devices", "Devices", Bluetooth],
];
/** `onSwitch` is there if somebody else could ride. */
export function SideMenu({ active, onSelect, name, onSwitch, children }) {
  const space = useSpaceOn();
  const item = (id, inside) => (
    <button
      key={id}
      type="button"
      className="nav-item"
      data-pad-page={id}
      aria-current={active === id ? "page" : undefined}
      onClick={() => onSelect(id)}
    >
      {inside}
    </button>
  );
  return (
    <aside className="side">
      <div className="logo">
        {space ? <Art name="plane" /> : <Zap size={27} fill="currentColor" />}
        <span>Aero</span>
      </div>
      <nav>
        {(space ? spacePages : pages).map(([id, label, Icon]) =>
          item(
            id,
            <>
              <Icon size={19} />
              <span>{label}</span>
            </>,
          ),
        )}
        <div className="side-end">
          {children}
          <div className="rider">
            {item(
              "settings",
              <>
                <b aria-hidden="true">{name.slice(0, 1).toUpperCase()}</b>
                <span title={name + ": profile and settings"}>{name}</span>
                <span className="sr-only">: profile and settings</span>
              </>,
            )}
            {onSwitch && (
              <button type="button" className="switch-rider" aria-label="Switch rider" title="Switch rider" onClick={onSwitch}>
                <Users size={18} />
              </button>
            )}
          </div>
        </div>
      </nav>
    </aside>
  );
}

/** The window has no title bar, so Aero has its buttons. main.tsx has them over every page,
 * and Quick settings has its own, as nothing else can be over it. A Mac only needs them in
 * full screen. */
export function WindowButtons() {
  const [{ bare, full, large }, setWindow] = useState({});
  useEffect(() => {
    void window.aero.displays().then(setWindow);
    return window.aero.listen((sent) => sent.type === "desktop" && setWindow(sent));
  }, []);
  // The pages leave room for them.
  useEffect(() => {
    document.documentElement.toggleAttribute("data-bare", !!bare);
  }, [bare]);
  if (!bare) return null;
  const size = large ? "Leave full screen" : "Full screen";
  return (
    <>
      {!full && <div className="window-top" />}
      <div className="desk window-buttons">
        {!full && (
          <button type="button" aria-label="Minimize" title="Minimize" onClick={() => window.aero.minimize()}>
            <Minus size={18} />
          </button>
        )}
        <button type="button" aria-label={size} title={size} onClick={() => window.aero.resize()}>
          {large ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
        <button type="button" aria-label="Close Aero" title="Close Aero" onClick={() => window.aero.close()}>
          <X size={19} />
        </button>
      </div>
    </>
  );
}

export const Head = ({ title, children }) => (
  <header className="head">
    <h1>{title}</h1>
    {children}
  </header>
);

/** How many sensors are connected. Green once a ride can start. */
export const Connected = ({ count, issue, onClick }) => (
  <button type="button" className="pill" data-ready={!issue} title={issue || "Ready to ride"} onClick={onClick}>
    {count ? count + " connected" : "Connect devices"}
  </button>
);

/** A button that opens a small menu or a few fields below it. The children get `close`.
 * A click outside, Escape and the controller's B close it. */
export function Popover({ label, name, icon = <ChevronDown size={15} />, className = "btn", align = "end", disabled, children }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const button = useRef(null);
  const id = useId();
  function close() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }
  useBack(open, close);
  useEffect(() => {
    if (!open) return;
    const controls = () => [...root.current.querySelectorAll(".pop :is(button, input, select, summary):enabled")];
    controls()[0]?.focus({ preventScroll: true });
    root.current.querySelector(".pop").scrollIntoView({ block: "nearest" });
    const outside = (e) => !root.current.contains(e.target) && setOpen(false);
    function key(e) {
      // The open list of a menu in here takes its own keys.
      if (e.target.matches("option")) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!step || e.target.matches("input, select")) return;
      e.preventDefault();
      const list = controls();
      list[(list.indexOf(document.activeElement) + step + list.length) % list.length]?.focus();
    }
    const el = root.current;
    document.addEventListener("pointerdown", outside, true);
    el.addEventListener("focusout", left);
    el.addEventListener("keydown", key);
    // Tab goes on to the page, and closes this.
    function left(e) {
      if (e.relatedTarget && !el.contains(e.relatedTarget)) setOpen(false);
    }
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      el.removeEventListener("focusout", left);
      el.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div className="popover" ref={root}>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={name && label && !label.startsWith(name) ? name + ", " + label : label || name}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {label}
        {icon}
      </button>
      {open && (
        <div id={id} className="pop" data-align={align} data-pad-root role="dialog" aria-label={name || String(label)}>
          {typeof children === "function" ? children(close) : children}
        </div>
      )}
    </div>
  );
}

export const Item = ({ label, note, value, children, ...rest }) => (
  <button type="button" className="item" {...rest}>
    {children}
    <span className="grow">
      {label}
      {note && <small>{note}</small>}
    </span>
    {value && <small>{value}</small>}
  </button>
);

/** A switch in the text, outside a list. */
export const Toggle = ({ label, on, onChange, title }) => (
  <label className="toggle" title={title}>
    <input type="checkbox" role="switch" className="switch" checked={!!on} onChange={(e) => onChange(e.target.checked)} />
    {label}
  </label>
);

export const Tabs = ({ label, value, options, onChange }) => (
  <div className="segments" role="group" aria-label={label}>
    {options.map(([id, name]) => (
      <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
        {name}
      </button>
    ))}
  </div>
);

/** The shape of a workout, without numbers. `top` is the % of FTP at the top. */
export const Bars = React.memo(function Bars({ intervals, top = Math.max(110, ...intervals.map((b) => b.pctFtp)) }) {
  const total = intervals.reduce((n, b) => n + b.durationSec, 0) || 1;
  let x = 0;
  return (
    <svg className="bars" viewBox={`0 0 ${total} ${top}`} preserveAspectRatio="none" aria-hidden="true">
      {intervals.map((b, i) => {
        const gap = b.durationSec > 89 ? total * 0.003 : 0;
        const bar = (
          <rect
            key={i}
            x={x}
            y={top - b.pctFtp}
            width={Math.max(1, b.durationSec - gap)}
            height={b.pctFtp}
            fill={ZONES[b.zone]?.color}
          />
        );
        x += b.durationSec;
        return bar;
      })}
    </svg>
  );
});

/** A small picture of a workout, for lists. */
export const Shape = ({ workout }) =>
  workout?.intervals?.length ? (
    <span className="shape">
      <Bars intervals={workout.intervals} />
    </span>
  ) : null;

/** The two numbers that every workout shows. */
export const Facts = ({ workout: w, ftp, scale, large }) => (
  <Numbers
    large={large}
    rows={[
      [w.durationMin, "min"],
      [workoutKcal(w, ftp, scale), "kcal"],
    ]}
  />
);
export const Numbers = ({ rows, large }) => (
  <p className={"facts" + (large ? " large" : "")}>
    {rows.map(([value, unit]) => (
      <span key={unit}>
        <b>{value ?? "–"}</b> {unit}
      </span>
    ))}
  </p>
);

/** Everything next to a dialog and its parents, but no message (its Undo still works), and
 * not the window's own buttons. */
function pageBehind(dialog) {
  const found = [];
  for (let node = dialog; node.parentElement && node !== document.body; node = node.parentElement)
    for (const other of node.parentElement.children)
      if (other !== node && !other.inert && !other.matches("[role=status], .window-buttons, .window-top")) found.push(other);
  return found;
}

/** A question over the page. Without onClose it needs an answer. */
export function Dialog({ label, onClose, wide, children }) {
  const panel = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useBack(!!onClose, onClose);
  useEffect(() => {
    const from = document.activeElement;
    const page = pageBehind(panel.current);
    for (const part of page) part.inert = true;
    panel.current.focus({ preventScroll: true });
    const leave = () => {
      for (const part of page) part.inert = false;
      if (from?.isConnected) from.focus({ preventScroll: true });
    };
    if (!onClose) return leave;
    // An open list of a menu in here takes the key first.
    const key = (e) => {
      if (e.key !== "Escape" || e.target.matches?.("option") || panel.current.closest("[inert]")) return;
      // Quick settings below this stay open.
      e.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      leave();
    };
  }, []);
  return (
    <div role="dialog" aria-modal="true" aria-label={label} className="dialog" data-wide={wide || undefined}>
      <div ref={panel} tabIndex={-1}>
        <div className="line">
          <h2 className="grow">{label}</h2>
          {onClose && (
            <button type="button" className="text-btn" aria-label="Close" onClick={onClose}>
              <X size={19} />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}
