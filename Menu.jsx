// Settings lists for the Android app: a short label, the control on the right,
// and at most a few words below. The desktop uses them for the setup on first
// start and the question before a ride.
import React, { useEffect, useRef, useState } from "react";
import { ChevronRight, Minus, Plus } from "lucide-react";
import { Shape, span } from "./Desk.jsx";
import { haptic } from "./platform.mjs";
import { stepLength } from "./training.mjs";

export function Group({ title, action, children }) {
  return (
    <section className="menu">
      {title && (
        <div className="menu-title">
          <h2>{title}</h2>
          {action}
        </div>
      )}
      <div className="menu-rows">{children}</div>
    </section>
  );
}

export function Text({ label, note }) {
  return (
    <span className="menu-text">
      <span className="menu-label">{label}</span>
      {note && <span className="menu-note">{note}</span>}
    </span>
  );
}

/** With onClick the whole row is a button. `value` is what is set now, and `workout` shows
 * its picture. */
export function Row({ icon: Icon, workout, label, note, value, onClick, disabled, tone, children }) {
  const inside = (
    <>
      {Icon && <Icon size={22} className="menu-icon" />}
      <Shape workout={workout} />
      <Text label={label} note={note} />
      {value != null && <span className="menu-value">{value}</span>}
      {children}
      {onClick && !children && <ChevronRight size={18} className="menu-more" />}
    </>
  );
  return onClick ? (
    <button type="button" className={"menu-row " + (tone || "")} disabled={disabled} onClick={onClick}>
      {inside}
    </button>
  ) : (
    <div className="menu-row">{inside}</div>
  );
}

/** Buttons in even columns (see Even), with their label above. `on` tells which ones are
 * chosen. The third part of an option is how many columns it takes. */
export function Picks({ label, name = label, options, columns = 3, narrow, on, style, onPick }) {
  return (
    <div className="picks" role="group" aria-label={name}>
      {label && <span className="menu-label">{label}</span>}
      <Even columns={columns} narrow={narrow} all={options.reduce((n, [, , span = 1]) => n + span, 0)}>
        {options.map(([id, text, span]) => (
          <button
            key={id}
            type="button"
            className="chip"
            aria-pressed={on(id)}
            style={{ ...style?.(id), gridColumn: span && `span ${span}` }}
            onClick={() => onPick(id)}
          >
            {text}
          </button>
        ))}
      </Even>
    </div>
  );
}

/** `columns` on a phone held upright, `narrow` on a small one, and `all` in one row where there is room. */
export const Even = ({ columns, narrow = columns, all, children }) => (
  <div className="even" style={{ "--columns": columns, "--narrow": narrow, "--all": all }}>
    {children}
  </div>
);

/** What a button above did. New text scrolls into view. */
export function Status({ text }) {
  const line = useRef(null);
  const [first] = useState(text);
  useEffect(() => {
    if (text !== first) line.current?.scrollIntoView({ block: "nearest" });
  }, [text]);
  return text ? (
    <p ref={line} role="status" className="menu-status">
      {text}
    </p>
  ) : null;
}

export function Switch({ label, note, checked, onChange, disabled }) {
  return (
    <label className="menu-row">
      <Text label={label} note={note} />
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={!!checked}
        disabled={disabled}
        onChange={(e) => {
          haptic();
          onChange(e.target.checked);
        }}
      />
    </label>
  );
}

/** A menu, whose list select.css draws. `options` is [value, name] pairs, or groups of them. */
export function Choice({ label, note, value, options, onChange, disabled }) {
  const list = (pairs) =>
    pairs.map(([id, name]) => (
      <option key={id} value={id}>
        {name}
      </option>
    ));
  return (
    <label className="menu-row">
      <Text label={label} note={note} />
      <select
        className="menu-select"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {Array.isArray(options)
          ? list(options)
          : Object.entries(options).map(([name, pairs]) => (
              <optgroup key={name} label={name}>
                <legend>{name}</legend>
                {list(pairs)}
              </optgroup>
            ))}
      </select>
    </label>
  );
}

/** Saves when the rider leaves the field. A value out of range goes back. With
 * `live` it saves every keystroke, and null for what isn't a value yet. A controller steps
 * through the numbers (usePadNavigation.js), from `usual` when there is none. */
export function Field({ label, note, value, unit, min, max, step = 1, type = "number", disabled, live, usual, onChange }) {
  const [text, setText] = useState(String(value ?? ""));
  const [refused, setRefused] = useState(false);
  /** The value of a text, or null. Some keyboards only have a decimal comma. */
  function read(entry) {
    const trimmed = entry.trim();
    if (!trimmed || type !== "number") return trimmed || null;
    const next = Number(trimmed.replace(",", "."));
    return next >= min && next <= max && (step !== 1 || Number.isInteger(next)) ? next : null;
  }
  useEffect(() => {
    // Leaves alone what the rider is typing.
    if (!live || read(text) !== (value ?? null)) setText(String(value ?? ""));
  }, [value]);
  function save() {
    const next = read(text);
    setRefused(wrong);
    if (next == null) setText(String(value ?? ""));
    else if (next !== value) onChange(next);
  }
  const wrong = type === "number" && !!text.trim() && read(text) == null;
  return (
    <label className="menu-row">
      <Text label={label} note={wrong || refused ? `${min}–${max}${unit ? " " + unit : ""}` : note} />
      <span className="menu-entry" data-unit={unit}>
        <input
          aria-invalid={wrong || undefined}
          className={"menu-input " + (type === "number" ? "tabular" : "menu-input-wide")}
          type={type === "number" ? "text" : type}
          inputMode={type === "number" ? (step === 1 ? "numeric" : "decimal") : undefined}
          enterKeyHint="done"
          maxLength={40}
          {...(type === "number" && { "data-min": min, "data-max": max, "data-step": Math.max(step, 0.5), "data-usual": usual ?? min })}
          value={text}
          disabled={disabled}
          onChange={(e) => {
            setText(e.target.value);
            setRefused(false);
            if (live) onChange(read(e.target.value));
          }}
          onFocus={(e) => e.target.select()}
          onBlur={save}
          onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
        />
        {unit && <span className="menu-unit">{unit}</span>}
      </span>
    </label>
  );
}

const LB = 2.20462262185;

/** `value` is in kilograms, whatever the rider reads. */
export function WeightField({ value, imperial, min = 20, max = 300, onChange, ...rest }) {
  const unit = imperial ? LB : 1;
  return (
    <Field
      label="Weight"
      unit={imperial ? "lb" : "kg"}
      min={Math.ceil(min * unit)}
      max={Math.floor(max * unit)}
      step={0.1}
      value={value == null ? null : +(value * unit).toFixed(1)}
      usual={Math.round(75 * unit)}
      onChange={(next) => onChange(next == null ? null : next / unit)}
      {...rest}
    />
  );
}

export function UnitsField({ imperial, onChange }) {
  return (
    <Segments
      label="Units"
      value={!!imperial}
      options={[
        [false, "Metric"],
        [true, "Imperial"],
      ]}
      onChange={onChange}
    />
  );
}

export function ExperienceField({ value, onChange }) {
  return (
    <Choice
      label="Experience"
      value={value ?? "intermediate"}
      options={[
        ...(value === "" ? [["", "Choose"]] : []),
        ["beginner", "Beginner"],
        ["intermediate", "Intermediate"],
        ["experienced", "Experienced"],
      ]}
      onChange={onChange}
    />
  );
}

/** Which workouts plans, the Library and suggestions use. */
export function CatalogField({ profile, setProfile }) {
  return (
    <Choice
      label="Workout catalog"
      value={profile.fullCatalog === true ? "full" : ""}
      options={[
        ["", "Aero (255)"],
        ["full", "Large (3,500)"],
      ]}
      onChange={(name) => setProfile((prev) => ({ ...prev, fullCatalog: name === "full" }))}
    />
  );
}

/** The length of a ride, in quarters of an hour. Nothing for a workout that has only one. */
export function Length({ workout, onChange }) {
  if (!workout.least) return null;
  const to = (way) => {
    const next = stepLength(workout, way);
    return next && (() => onChange(next));
  };
  return <LengthSteps text={span(workout.durationMin)} less={to(-1)} more={to(1)} />;
}
/** A length with a button on each side. Without `less` or `more` it's the last one. */
export function LengthSteps({ text, less, more }) {
  const step = (run, name, Icon) => (
    <button
      type="button"
      className="menu-step"
      aria-label={name}
      disabled={!run}
      onClick={() => {
        haptic();
        run();
      }}
    >
      <Icon size={18} />
    </button>
  );
  return (
    <span className="length" role="group" aria-label="Length">
      {step(less, "Shorter", Minus)}
      <b role="status">{text}</b>
      {step(more, "Longer", Plus)}
    </span>
  );
}

export function DateRow({ label, value, min, max, onChange }) {
  return (
    <label className="menu-row">
      <Text label={label} />
      <input
        className="menu-input menu-input-wide"
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/** Buttons for a number, easy to hit on the bike. It is set once the taps stop. */
export function Stepper({ label, value, unit, min, max, step, onChange }) {
  const [next, setNext] = useState(value);
  const waiting = useRef(null);
  const latest = useRef(onChange);
  latest.current = onChange;
  function flush() {
    if (!waiting.current) return;
    clearTimeout(waiting.current.timer);
    const { value } = waiting.current;
    waiting.current = null;
    latest.current(value);
  }
  useEffect(() => {
    if (!waiting.current) setNext(value);
  }, [value]);
  useEffect(() => flush, []);
  function move(by) {
    haptic();
    const value = Math.min(max, Math.max(min, next + by));
    clearTimeout(waiting.current?.timer);
    waiting.current = { value, timer: setTimeout(flush, 400) };
    setNext(value);
  }
  return (
    <div className="menu-row">
      <Text label={label} />
      <button type="button" className="menu-step" aria-label={"Lower " + label} disabled={next <= min} onClick={() => move(-step)}>
        <Minus size={18} />
      </button>
      <span className="menu-value menu-stepped" role="status">
        {next + unit}
      </span>
      <button type="button" className="menu-step" aria-label={"Raise " + label} disabled={next >= max} onClick={() => move(step)}>
        <Plus size={18} />
      </button>
    </div>
  );
}

/** A slider below its label and value. */
export function Slide({ label, value, text, children, ...range }) {
  const { onChange, ...rest } = range;
  const at = (100 * (value - rest.min)) / (rest.max - rest.min);
  return (
    <div className="menu-row menu-tall">
      <span className="menu-line">
        <Text label={label} />
        <span className="menu-value">{text}</span>
        {children}
      </span>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={String(text)}
        style={{ "--at": at + "%" }}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
        {...rest}
      />
    </div>
  );
}

/** Two to four short options side by side. */
export function Segments({ label, value, options, onChange }) {
  const buttons = (
    <span className="segments" role="group" aria-label={label}>
      {options.map(([id, name]) => (
        <button
          key={String(id)}
          type="button"
          aria-pressed={value === id}
          onClick={() => {
            haptic();
            onChange(id);
          }}
        >
          {name}
        </button>
      ))}
    </span>
  );
  return (
    <div className="menu-row">
      <Text label={label} />
      {buttons}
    </div>
  );
}

/** One round button for each day, from Monday. `only` has the days to choose from. */
export function Days({ label, names, value, only, onToggle }) {
  return (
    <div className="menu-row menu-tall">
      <Text label={label} />
      <span className="day-picks" role="group" aria-label={label} data-pad-grid>
        {[1, 2, 3, 4, 5, 6, 0].map((day) => (
          <button
            key={day}
            type="button"
            aria-label={names[day]}
            aria-pressed={value.includes(day)}
            disabled={only && !only.includes(day)}
            onClick={() => {
              haptic();
              onToggle(day);
            }}
          >
            {names[day][0]}
          </button>
        ))}
      </span>
    </div>
  );
}

/** A long value below its label. The caller keeps every keystroke. */
export function TextField({ label, note, value, onChange, type = "text", placeholder, autoComplete = "off", inputMode, onEnter }) {
  return (
    <label className="menu-row menu-tall">
      <Text label={label} note={note} />
      <input
        className="menu-input menu-input-full"
        type={type}
        autoComplete={autoComplete}
        inputMode={inputMode}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        placeholder={placeholder}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.target.blur();
          onEnter?.();
        }}
      />
    </label>
  );
}
