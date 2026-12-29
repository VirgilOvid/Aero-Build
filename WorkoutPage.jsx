// The page where riders make their own workouts, opened from the Library. The rules are in
// custom.mjs. The desktop has the fields of the picked step beside the list, the phone in a sheet.
import React, { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Copy, Minus, Plus, Repeat, Trash2, Undo2, Ungroup } from "lucide-react";
import { Sheet } from "./AndroidShell";
import { unsaved } from "./Ask.jsx";
import {
  ADD, add, autoName, blank, canMove, change, clock, copy, edit, find, group, LIMITS, move, nameOf, nextLength,
  problem, readCadence, readClock, seconds, stepsOf, toBlocks, ungroup,
} from "./custom.mjs";
import "./custom.css";
import { Head, span, title, useRemembered } from "./Desk.jsx";
import { Segments, Text } from "./Menu.jsx";
import { haptic } from "./platform.mjs";
import { colorOf, powerText, StepChart, wattsOf } from "./StepChart.jsx";
import { workout, workoutKcal } from "./training.mjs";

/** `how` it opened: for a new one, to change one, or with a copy of another. */
export const PAGE_TITLE = { new: "New workout", edit: "Edit workout", copy: "New workout" };

function useEditor({ desk, how, from, onSave }) {
  const [first] = useState(() => (from ? stepsOf(from) : blank()));
  const [firstName] = useState(() => (how === "edit" ? from.name : how === "copy" ? title(from) + " copy" : ""));
  const [name, setName] = useState(firstName);
  const [{ steps, undo }, set] = useState({ steps: first, undo: [], tag: "" });
  const [wanted, pick] = useState(desk ? first[0]?.key : null); // The desktop always shows one.
  // Undo can take it away.
  const one = (wanted && find(steps, wanted)) || (desk ? steps[0] : undefined);
  const picked = one?.key ?? null;
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState("");
  /** Changes with the same tag are one for Undo until settle(), such as those while a mark
   * moves, or several taps on the same button. */
  function act(next, tag = "") {
    setRefused("");
    set((old) => {
      const steps = typeof next === "function" ? next(old.steps) : next;
      if (steps === old.steps) return old;
      return { steps, tag, undo: tag && tag === old.tag ? old.undo : [...old.undo, old.steps].slice(-100) };
    });
  }
  const blocks = useMemo(() => toBlocks(steps), [steps]);
  const w = useMemo(
    () => (blocks.length ? workout({ id: "draft", source: "Local", name: "", description: "", blocks }) : null),
    [blocks],
  );
  const suggested = autoName(steps);
  const changed = useMemo(
    () => name.trim() !== firstName || JSON.stringify(blocks) !== JSON.stringify(toBlocks(first)),
    [name, blocks],
  );
  useEffect(() => {
    unsaved.now = changed;
    return () => {
      unsaved.now = false;
    };
  }, [changed]);
  const wrong = problem(steps);
  async function save() {
    setBusy(true);
    try {
      await onSave(
        { name: (name.trim() || suggested).slice(0, 160), description: (how === "edit" && from.description) || "", blocks },
        how === "edit" ? from.id : undefined,
      );
    } catch (e) {
      setRefused(e.message);
      setBusy(false);
    }
  }
  return {
    steps, w, name, setName, suggested, picked, pick, act,
    one,
    update: (key, values) => act((old) => edit(old, key, (one) => [change(one, values)]), key + Object.keys(values)),
    settle: () => set((old) => ({ ...old, tag: "" })),
    undo: undo.length ? () => set({ steps: undo.at(-1), undo: undo.slice(0, -1), tag: "" }) : null,
    insert(kind) {
      const one = ADD[kind][1]();
      act((old) => add(old, one, picked));
      pick(one.key);
    },
    save: busy || wrong || (how === "edit" && !changed) ? null : save,
    note: refused || wrong,
  };
}

/** A small picture for each thing to add. */
const SHAPES = {
  warmup: "M1 15V11L23 2V15Z",
  steady: "M1 15V6H23V15Z",
  intervals: "M1 15V2H6V11H9V2H14V11H17V2H22V15Z",
  ramp: "M1 15V13L23 1V15Z",
  cooldown: "M1 15V2L23 11V15Z",
};
const AddSteps = ({ onAdd }) => (
  <div className="step-adds" role="group" aria-label="Add a step">
    {Object.entries(ADD).map(([kind, [label]]) => (
      <button key={kind} type="button" onClick={() => onAdd(kind)}>
        <svg viewBox="0 0 24 16" aria-hidden="true">
          <path d={SHAPES[kind]} />
        </svg>
        {label}
      </button>
    ))}
  </div>
);

function StepRow({ one, ftp, picked, onPick }) {
  const [pct, watts] = powerText(one, ftp);
  return (
    <button type="button" className="step-row" aria-pressed={picked === one.key} onClick={() => onPick(one.key)}>
      <i style={{ background: `linear-gradient(90deg, ${colorOf(one.from)}, ${colorOf(one.to)})` }} />
      <span className="step-name">
        {nameOf(one)}
        {one.cadence && <small>{one.cadence.replace("-", "–")} rpm</small>}
      </span>
      <b>{clock(one.sec)}</b>
      <b>{pct}</b>
      <span className="step-watts">{watts}</span>
    </button>
  );
}
const StepList = ({ steps, ...rest }) => (
  <div className="step-list">
    {steps.map((one) =>
      one.steps ? (
        <div key={one.key} className="step-group" role="group" aria-label={`Repeat ${one.times} times`}>
          <button type="button" className="step-row" aria-pressed={rest.picked === one.key} onClick={() => rest.onPick(one.key)}>
            <Repeat size={16} aria-hidden />
            <span className="step-name">{one.times}×</span>
            <b>{clock(seconds([one]))}</b>
          </button>
          {one.steps.map((s) => (
            <StepRow key={s.key} one={s} {...rest} />
          ))}
        </div>
      ) : (
        <StepRow key={one.key} one={one} {...rest} />
      ),
    )}
  </div>
);

/** A value with its own way to read what is typed, and buttons for a bit less or more. */
function Value({ label, text, unit, wide, read, onChange, onStep, ...rest }) {
  const [entry, setEntry] = useState(null); // While somebody types
  function save() {
    const value = entry == null || entry === text ? undefined : read(entry);
    if (value !== undefined && !Number.isNaN(value)) onChange(value);
    setEntry(null);
  }
  const button = (way, name, Icon) => (
    <button
      type="button"
      className="menu-step"
      aria-label={`${name} ${label.toLowerCase()}`}
      onClick={() => {
        haptic();
        onStep(way);
      }}
    >
      <Icon size={18} />
    </button>
  );
  return (
    <div className="menu-row">
      <Text label={label} />
      {onStep && button(-1, "Less", Minus)}
      <span className="menu-entry" data-unit={unit}>
        <input
          className={"menu-input tabular" + (wide ? " step-wide" : "")}
          aria-label={label}
          enterKeyHint="done"
          maxLength={12}
          value={entry ?? text}
          onChange={(e) => setEntry(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={save}
          onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
          {...rest}
        />
        {unit && <span className="menu-unit">{unit}</span>}
      </span>
      {onStep && button(1, "More", Plus)}
    </div>
  );
}
const number = (text) => (text.trim() ? Number(text.replace(",", ".")) : NaN);

/** Everything about the picked step or repeat. `onGone` is after it was removed. */
function Fields({ editor, ftp, unit, setUnit, onGone }) {
  const { one, update, settle, steps, act, pick } = editor;
  const set = (values) => update(one.key, values);
  // What was typed is one change.
  const enter = (values) => {
    settle();
    set(values);
    settle();
  };
  const power = (label, keys) => {
    const pct = one[keys[0]];
    const inWatts = unit === "W";
    const give = (value, put = enter) => put(Object.fromEntries(keys.map((key) => [key, inWatts ? (100 * value) / ftp : value])));
    const now = inWatts ? wattsOf(pct, ftp) : Math.round(pct * 10) / 10;
    return (
      <Value label={label} unit={unit} inputMode="decimal" text={String(now)} read={number} onChange={give} onStep={(way) => give(inWatts ? now + 5 * way : Math.round(pct) + way, set)} />
    );
  };
  const button = (label, Icon, onClick, disabled) => (
    <button type="button" disabled={disabled} onClick={onClick}>
      <Icon size={18} aria-hidden />
      {label}
    </button>
  );
  const ramp = !one.steps && one.from !== one.to;
  return (
    <>
      <div className="menu-rows">
        {one.steps ? (
          <Value label="Rounds" inputMode="numeric" text={String(one.times)} read={number} onChange={(times) => enter({ times })} onStep={(way) => set({ times: one.times + way })} />
        ) : (
          <>
            <Value label="Length" inputMode="text" text={clock(one.sec)} read={(text) => readClock(text) ?? undefined} onChange={(sec) => enter({ sec })} onStep={(way) => set({ sec: nextLength(one.sec, way) })} />
            {ramp ? (
              <>
                {power("From", ["from"])}
                {power("To", ["to"])}
              </>
            ) : (
              power("Power", ["from", "to"])
            )}
            <Segments label="Power in" value={unit} options={[["%", "%"], ["W", "W"]]} onChange={setUnit} />
            <Segments
              label="Shape"
              value={ramp}
              options={[[false, "Steady"], [true, "Ramp"]]}
              onChange={(slope) => slope !== ramp && enter({ to: slope ? one.from + (one.from > LIMITS.pct[1] - 20 ? -20 : 20) : one.from })}
            />
            <Value label="Cadence" unit="rpm" wide inputMode="text" placeholder="–" text={one.cadence ?? ""} read={readCadence} onChange={(cadence) => enter({ cadence })} />
          </>
        )}
      </div>
      <div className="step-acts">
        {button("Earlier", ArrowUp, () => act(move(steps, one.key, -1)), !canMove(steps, one.key, -1))}
        {button("Later", ArrowDown, () => act(move(steps, one.key, 1)), !canMove(steps, one.key, 1))}
        {button("Copy", Copy, () => {
          const [next, key] = copy(steps, one.key);
          act(next);
          pick(key);
        })}
        {one.steps
          ? button("Split", Ungroup, () => {
              const left = ungroup(steps, one.key);
              act(left);
              onGone(left);
            })
          : button("Repeat", Repeat, () => {
              const next = group(steps, one.key);
              act(next);
              pick(next.find((s) => s.steps?.some((t) => t.key === one.key)).key);
            }, steps.some((s) => s.steps?.some((t) => t.key === one.key)))}
        {button("Delete", Trash2, () => {
          const left = edit(steps, one.key, () => []);
          act(left);
          onGone(left);
        })}
      </div>
    </>
  );
}

/** What takes the place of a step that is gone. */
const nearest = (left, key, before) => {
  const at = before.findIndex((one) => one.key === key || one.steps?.some((s) => s.key === key));
  return (left[Math.min(at, left.length - 1)] ?? null)?.key ?? null;
};

const FactLine = ({ w, ftp }) =>
  w && (
    <p className="facts">
      <span>
        <b>{span(w.durationSec / 60)}</b>
      </span>
      <span>
        <b>{workoutKcal(w, ftp)}</b> kcal
      </span>
      <span>
        Level <b>{w.level}</b>
      </span>
      <span>
        <b>{w.tss}</b> TSS
      </span>
      <span>
        IF <b>{w.ifVal.toFixed(2)}</b>
      </span>
    </p>
  );

/** `onSave(row, before)` saves it, with the id of the one that it replaces. */
export default function WorkoutPage({ desk, how, from, ftp, onSave, onLeave }) {
  const editor = useEditor({ desk, how, from, onSave });
  const { steps, w, name, setName, suggested, picked, pick, one, update, settle, undo, insert, save, note } = editor;
  const [unit, setUnit] = useRemembered("power-unit", "%");
  const [open, setOpen] = useState(false); // The phone's sheet
  const fields = { editor, ftp, unit, setUnit, onGone: (left) => (setOpen(false), pick(desk ? nearest(left, picked, steps) : null)) };
  // Undo without a mouse. A field has its own.
  useEffect(() => {
    if (!undo) return;
    const key = (e) => {
      if (e.key.toLowerCase() !== "z" || !(e.ctrlKey || e.metaKey) || e.target.matches("input")) return;
      e.preventDefault();
      undo();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [undo]);

  const chart = (
    <StepChart
      steps={steps}
      ftp={ftp}
      picked={picked}
      onPick={(key) => (!desk && key === picked ? setOpen(true) : pick(key))}
      onChange={update}
      onDone={settle}
    />
  );
  const nameField = (
    <input className="step-title" aria-label="Name" maxLength={160} placeholder={suggested || "Name"} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.target.blur()} />
  );
  const back = (
    <button type="button" className={desk ? "text-btn" : "icon-button"} aria-label="Undo" title="Undo" disabled={!undo} onClick={undo}>
      <Undo2 size={19} />
    </button>
  );
  if (desk)
    return (
      <div className="workout-page">
        <Head title={PAGE_TITLE[how]}>
          {note && <small role="alert">{note}</small>}
          {back}
          <button type="button" className="btn" onClick={onLeave}>
            Cancel
          </button>
          <button type="button" className="btn go" disabled={!save} onClick={save}>
            Save
          </button>
        </Head>
        <div className="split">
          <div className="workout-page">
            {nameField}
            <FactLine w={w} ftp={ftp} />
            {chart}
            <AddSteps onAdd={insert} />
            <StepList steps={steps} ftp={ftp} picked={picked} onPick={pick} />
          </div>
          {one && (
            <section className="details" aria-label="Step">
              <h2>{one.steps ? "Repeat" : nameOf(one)}</h2>
              <Fields key={one.key} {...fields} />
            </section>
          )}
        </div>
      </div>
    );
  return (
    <div className="workout-page">
      <div className="line">
        {nameField}
        {back}
      </div>
      <FactLine w={w} ftp={ftp} />
      {chart}
      <StepList
        steps={steps}
        ftp={ftp}
        picked={picked}
        onPick={(key) => {
          haptic();
          pick(key);
          setOpen(true);
        }}
      />
      <AddSteps
        onAdd={(kind) => {
          haptic();
          insert(kind);
          setOpen(true);
        }}
      />
      <div className="menu-foot">
        {note && <p role="alert">{note}</p>}
        <button type="button" disabled={!save} onClick={save}>
          Save
        </button>
      </div>
      {open && one && (
        <Sheet label={one.steps ? "Repeat" : nameOf(one)} onClose={() => setOpen(false)}>
          <Fields key={one.key} {...fields} />
        </Sheet>
      )}
    </div>
  );
}
