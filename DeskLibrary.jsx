// The desktop's Library: one row of filters, cards, and one workout over them. New workouts
// are made in WorkoutPage.jsx.
import React, { useEffect, useRef, useState } from "react";
import { Check, Heart, Play, Search, X } from "lucide-react";
import { useAccount } from "./account.mjs";
import { canEdit, isOwn } from "./custom.mjs";
import { Connected, Dialog, Head, Item, longDay, onDay, Popover, span, Tabs, title } from "./Desk.jsx";
import { ask } from "./Ask.jsx";
import { atPosition, offPosition, rangeText, sliderPosition, sliders } from "./filters.mjs";
import { ZONES } from "./IntervalProfileChart";
import { Length } from "./Menu.jsx";
import { PowerChart } from "./PowerChart.jsx";
import { kindOf } from "./levels.mjs";
import { response, reserve, RESERVE_FLOOR, withinLoad } from "./dose.mjs";
import { libraryId } from "./search.mjs";
import { workoutKcal } from "./training.mjs";
import { batchText, STYLES, useBuilder } from "./useBuilder.js";

const counted = (n) => `${n.toLocaleString()} ${n === 1 ? "workout" : "workouts"}`;
const any = (text) => (text === "Off" ? "Any" : text);
const SORTS = [
  ["level", "Lowest level"],
  ["recommended", "Best match"],
  ["shortest", "Shortest"],
  ["tss", "Highest TSS"],
  ["if", "Highest intensity"],
];
const SOURCES = [
  ["", "All"],
  ["Aero", "Aero"],
  ["Domestique", "Domestique"],
  ["Trainer tests", "Trainer tests"],
];

/** A slider for a length, a level or a load, and its exact limits. */
function RangeField({ id, label, ranges, setRanges }) {
  const def = sliders[id];
  const range = ranges[id];
  const text = any(rangeText(id, range));
  function set(next) {
    setRanges((prev) => {
      const { [id]: _, ...rest } = prev;
      return next.min == null && next.max == null ? rest : { ...rest, [id]: next };
    });
  }
  const limit = (key, name) => (
    <input
      type="number"
      className="field"
      aria-label={name + " " + label.toLowerCase()}
      placeholder={name}
      min="0"
      max={def.limit}
      step={def.precision}
      value={range?.[key] ?? ""}
      onChange={(e) =>
        set({ min: range?.min, max: range?.max, [key]: e.target.value === "" ? undefined : Number(e.target.value) })
      }
    />
  );
  return (
    <div className="range">
      <div className="line">
        <b className="grow">{label}</b>
        <output>{text}</output>
      </div>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={text}
        min={offPosition(id)}
        max={def.last}
        step={def.step}
        value={sliderPosition(id, range)}
        style={{ "--at": (100 * (sliderPosition(id, range) - offPosition(id))) / (def.last - offPosition(id)) + "%" }}
        onChange={(e) => set(atPosition(id, Number(e.target.value)))}
      />
      <div className="line">
        <small className="grow">Any</small>
        <small>{rangeText(id, atPosition(id, def.last))}</small>
      </div>
      <details>
        <summary>Exact range</summary>
        <div className="line">
          {limit("min", "Minimum")}
          {limit("max", "Maximum")}
        </div>
        {range?.min > range?.max && <p role="alert">Minimum exceeds maximum</p>}
      </details>
    </div>
  );
}

const filterClass = (set) => "filter" + (set ? " set" : "");
function RangeChip({ id, label, ranges, ...rest }) {
  const range = ranges[id];
  const text = rangeText(id, range);
  return (
    <Popover name={label} className={filterClass(range)} label={!range ? label : id === "minutes" ? text : label + " " + text}>
      <RangeField id={id} label={label} ranges={ranges} {...rest} />
    </Popover>
  );
}

function Pick({ label, value, options, onChange }) {
  return (
    <label className="line pick">
      <span className="grow">{label}</span>
      <select className="field" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

const clock = (seconds) => Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");

function Prescription({ w, rider, onRename }) {
  const [editing, setEditing] = useState(false);
  const { hrZoneSec, peakVo2Pct, vo2At90Sec } = response(w.intervals, rider);
  const work = w.intervals.reduce((s, b) => s + (b.phase === "work" ? b.durationSec : 0), 0);
  const aerobic = w.intervals.reduce((s, b) => s + (["preload", "endurance"].includes(b.phase) ? b.durationSec : 0), 0);
  const save = (value) => {
    onRename(libraryId(w.id), value);
    setEditing(false);
  };
  return (
    <>
      <div className="line">
        <small className="grow">
          IF <b>{w.ifVal.toFixed(2)}</b> · <b>{w.tss}</b> TSS
          {work > 0 && ` · ${clock(work)} work`}
          {work > 0 && aerobic > 0 && ` · ${clock(aerobic)} endurance`}
        </small>
        {!editing && <button type="button" className="text-btn" onClick={() => setEditing(true)}>Rename</button>}
      </div>
      {editing && (
        <form className="line" onSubmit={(e) => { e.preventDefault(); save(e.currentTarget.elements.displayName.value); }}>
          <input autoFocus className="field grow" aria-label="Display name for all lengths" name="displayName" maxLength={48} defaultValue={w.name} />
          <button className="btn go" type="submit">Save name</button>
          <button className="text-btn" type="button" onClick={() => save("")}>Use default</button>
          <button className="text-btn" type="button" onClick={() => setEditing(false)}>Cancel</button>
        </form>
      )}
      <details className="prescription">
        <summary>Workout structure and estimates</summary>
        <p>{w.technicalName}</p>
        {w.structure && (
          <p>
            Longest effort {clock(w.structure.longest)}
            {w.structure.above > 0 && ` · ${clock(w.structure.above)} above FTP`}
          </p>
        )}
        <p>Estimated heart rate by zone (% of max)</p>
        <div className="facts">{hrZoneSec.map((sec, i) => <span key={i}>Z{i + 1} <b>{clock(sec)}</b></span>)}</div>
        <p>Estimated peak VO₂ · {Math.round(peakVo2Pct)}% of max · {clock(vo2At90Sec)} at or above 90%</p>
        <small>Estimates from power, FTP and weight</small>
      </details>
      {w.zone === 1 && w.durationMin > 60 && <small>Long easy ride. Standalone recovery suggestions stop at 60 minutes.</small>}
      {reserve(w.intervals, rider) < RESERVE_FLOOR
        ? <small>Low estimated power reserve. Consider an easier ride.</small>
        : work > 0 && !withinLoad(w.intervals, kindOf(w)) && <small>This session exceeds Aero’s usual training load for this length.</small>}
    </>
  );
}

function Details({ workout, rider, onRename, ftp, day, favorite, onFavorite, onRide, onAdd, onSchedule, onSimilar, onEdit, onRemove, onClose }) {
  const [w, setLength] = useState(workout);
  return (
    <Dialog label={title(w)} wide onClose={onClose}>
      <PowerChart intervals={w.intervals} ftp={ftp} height={220} />
      {w.least ? (
        <div className="line">
          <Length workout={w} onChange={setLength} />
          <p className="facts">
            <b>{w.brief}</b>
            <span><b>{workoutKcal(w, ftp)}</b> kcal</span>
            <span>Level <b>{w.level}</b></span>
          </p>
        </div>
      ) : (
        <p className="facts">
          <span><b>{span(w.durationMin)}</b></span>
          <span><b>{workoutKcal(w, ftp)}</b> kcal</span>
          {w.source === "Local" && <span>Level <b>{w.level}</b></span>}
          {w.source === "Local" && <span><b>{w.tss}</b> TSS</span>}
        </p>
      )}
      {w.least && <Prescription w={w} rider={rider} onRename={onRename} />}
      <div className="line">
        <button type="button" className="btn go grow" data-pad-first onClick={() => (day ? onAdd : onRide)(w)}>
          {day ? (
            `Add to ${onDay(day, { weekday: "long" })}`
          ) : (
            <>
              <Play size={16} fill="currentColor" /> Ride
            </>
          )}
        </button>
        {!day && (
          <button type="button" className="btn" onClick={() => onSchedule(w)}>
            Schedule
          </button>
        )}
        <button type="button" className="btn" onClick={() => onSimilar(w)}>
          Similar
        </button>
        <button type="button" className="btn" aria-label="Favorite" aria-pressed={favorite} onClick={() => onFavorite(libraryId(w.id))}>
          <Heart size={16} fill={favorite ? "currentColor" : "none"} />
        </button>
      </div>
      {(canEdit(w) || w.source === "Local") && (
        <div className="line">
          {canEdit(w) && (
            <button type="button" className="text-btn" onClick={() => onEdit(isOwn(w.id) ? "edit" : "copy", w)}>
              {isOwn(w.id) ? "Edit" : "Edit a copy"}
            </button>
          )}
          {w.source === "Local" && (
            <button type="button" className="text-btn" onClick={() => onRemove(w)}>
              Remove
            </button>
          )}
        </div>
      )}
    </Dialog>
  );
}

function Generate({ onBuild, onClose }) {
  const builder = useBuilder();
  return (
    <Dialog label="Generate workouts" onClose={onClose}>
      <div className="stack generate">
        {builder.fields.map(([label, value, options, onChange]) => (
          <Pick key={label} label={label} value={value} options={options} onChange={onChange} />
        ))}
      </div>
      <button
        type="button"
        className="btn go"
        onClick={() => {
          onClose();
          onBuild(builder.want);
        }}
      >
        Generate
      </button>
    </Dialog>
  );
}

/** Where the rider's own workouts are kept. */
function Kept({ onAccount }) {
  const { on, busy, problem } = useAccount();
  if (on) return <small>{busy ? "Syncing…" : problem ? "Not synced" : "Saved to account"}</small>;
  return (
    <button type="button" className="text-btn" onClick={onAccount}>
      Sign in to sync
    </button>
  );
}

export default function DeskLibrary({
  tabs, // To the runs and the swims
  ownOnly,
  setOwnOnly,
  openAt,
  onMake,
  onAccount,
  list,
  rider,
  onRename,
  fullCatalog,
  ftp,
  search,
  setSearch,
  reading,
  filters: f,
  filterCount,
  batch,
  onBuild,
  onCloseBatch,
  alternatives,
  onAlternatives,
  onCloseAlternatives,
  favorites,
  setFavorites,
  message,
  problem,
  importing,
  onFiles,
  onRemove,
  addTo,
  onAdd,
  onCancelAdd,
  onRide,
  onSchedule,
  connected,
  issue,
  open,
}) {
  const [shown, setShown] = useState(24);
  const [selected, setSelected] = useState(openAt);
  const [generating, setGenerating] = useState(false);
  const picker = useRef(null);
  useEffect(() => setShown(24), [list]);
  const workout = selected && list.find((w) => w.id === selected);
  const filtered = filterCount > 0 || !!search.trim();
  const note = [alternatives ? counted(list.length) : reading, message, problem].filter(Boolean).join(" · ");
  const favorite = (id) => setFavorites((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));
  return (
    <>
      <Head title="Library">
        {tabs}
        <Tabs
          label="Workouts"
          value={alternatives || batch ? "" : ownOnly ? "own" : "all"}
          options={[["all", "All"], ["own", "Custom"]]}
          onChange={(which) => setOwnOnly(which === "own")}
        />
        <Popover label="New">
          {(shut) => (
            <>
              <Item label="Build workout" onClick={() => onMake("new")} />
              <Item
                label="Generate workouts"
                onClick={() => {
                  shut();
                  setGenerating(true);
                }}
              />
              <Item
                label={importing ? "Importing…" : "Import files"}
                note="ZWO, ERG or MRC"
                disabled={importing}
                onClick={() => {
                  shut();
                  picker.current.click();
                }}
              />
            </>
          )}
        </Popover>
        <input
          type="file"
          accept=".zwo,.erg,.mrc"
          multiple
          hidden
          ref={picker}
          onChange={(e) => {
            if (e.target.files.length) onFiles([...e.target.files]);
            e.target.value = "";
          }}
        />
        <Connected count={connected} issue={issue} onClick={() => open("devices")} />
      </Head>
      {addTo && (
        <div className="notice">
          <span className="grow">Choose a ride for {longDay(addTo)}</span>
          <button type="button" className="btn" onClick={onCancelAdd}>
            Cancel
          </button>
        </div>
      )}
      {alternatives ? (
        <div className="line wrap">
          <h2 className="grow similar">
            {alternatives.kind === "Similar" ? "Similar to" : alternatives.kind + " than"} {title(alternatives.anchor)}
          </h2>
          <Tabs
            label="Compared to it"
            value={alternatives.kind}
            options={["Similar", "Different style", "Easier", "Harder", "Shorter", "Longer"].map((kind) => [kind, kind])}
            onChange={(kind) => onAlternatives(alternatives.anchor, kind)}
          />
          <button type="button" className="btn" onClick={onCloseAlternatives}>
            Back to results
          </button>
        </div>
      ) : batch ? (
        <div className="line wrap">
          <h2 className="grow similar">{batchText(batch)}</h2>
          <button type="button" className="btn" onClick={() => onBuild(batch)}>
            Generate again
          </button>
          <button type="button" className="btn" onClick={onCloseBatch}>
            All workouts
          </button>
        </div>
      ) : (
        <div className="filters">
          <label className="find">
            <Search size={18} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search workouts"
              maxLength={250}
              placeholder="Try “45 min threshold” or “3×10”"
              onKeyDown={(e) => e.key === "Escape" && setSearch("")}
            />
            <small role="status">{counted(list.length)}</small>
          </label>
          <RangeChip id="minutes" label="Length" ranges={f.ranges} setRanges={f.setRanges} />
          <Popover
            name="Type"
            className={filterClass(f.zones.length)}
            label={!f.zones.length ? "Type" : f.zones.length > 1 ? f.zones.length + " types" : ZONES[f.zones[0]].name}
          >
            {Object.values(ZONES).map((z) => (
              <button
                key={z.id}
                type="button"
                className="item"
                aria-pressed={f.zones.includes(z.id)}
                onClick={() => f.setZones((old) => (old.includes(z.id) ? old.filter((id) => id !== z.id) : [...old, z.id]))}
              >
                <i style={{ background: z.color }} />
                <span className="grow">{z.name}</span>
                {f.zones.includes(z.id) && <Check size={17} />}
              </button>
            ))}
          </Popover>
          <RangeChip id="level" label="Level" ranges={f.ranges} setRanges={f.setRanges} />
          <Popover label="More" className={filterClass(f.favorites || f.matches || f.style || (f.source && !ownOnly) || f.ranges.tss || f.sortSet)}>
            {() => (
              <>
                <button type="button" className="item" aria-pressed={f.favorites} onClick={() => f.setFavorites(!f.favorites)}>
                  <span className="grow">Favorites</span>
                  {f.favorites && <Check size={17} />}
                </button>
                <button type="button" className="item" aria-pressed={f.matches} onClick={() => f.setMatches(!f.matches)}>
                  <span className="grow">Suggested today</span>
                  {f.matches && <Check size={17} />}
                </button>
                <RangeField id="tss" label="Training load (TSS)" ranges={f.ranges} setRanges={f.setRanges} />
                <Pick label="Style" value={f.style} options={STYLES} onChange={f.setStyle} />
                {!ownOnly && <Pick label="Source" value={f.source} options={fullCatalog ? SOURCES : SOURCES.filter(([id]) => id !== "Domestique")} onChange={f.setSource} />}
                <Pick label="Sort by" value={f.sort} options={SORTS} onChange={f.setSort} />
              </>
            )}
          </Popover>
          {filtered && (
            <button type="button" className="filter" onClick={f.clear} aria-label="Clear filters" title="Clear filters">
              <X size={17} />
            </button>
          )}
        </div>
      )}
      {(note || ownOnly) && (
        <div className="line" role="status">
          <small className="grow">{note}</small>
          {ownOnly && <Kept onAccount={onAccount} />}
        </div>
      )}
      <div>
        <div>
          <div className="cards" data-pad-grid>
            {list.slice(0, shown).map((w, i) => (
              <button
                key={w.id}
                data-pad-first={!i || undefined}
                type="button"
                className="card"
                data-workout-seconds={w.durationSec}
                onClick={() => setSelected(w.id)}
              >
                <b title={w.name}>{title(w)}</b>
                <small>{w.brief ?? ZONES[w.zone].name}</small>
                <PowerChart intervals={w.intervals} ftp={ftp} height={76} still />
                <small>
                  {span(w.durationMin)} · {workoutKcal(w, ftp)} kcal · Level {w.level}
                </small>
              </button>
            ))}
          </div>
          {!list.length &&
            (ownOnly && !filtered && !alternatives ? (
              <div className="none">
                <p className="sub">No custom workouts</p>
                <button type="button" className="btn go" onClick={() => onMake("new")}>
                  Build workout
                </button>
              </div>
            ) : (
              <p className="sub">{alternatives ? "Nothing similar" : "Nothing fits"}</p>
            ))}
          {list.length > shown && (
            <button type="button" className="btn more" onClick={() => setShown(shown + 24)}>
              Show more
            </button>
          )}
        </div>
        {workout && (
          <Details
            rider={rider}
            onRename={(id, name) => { onRename(id, name); setSelected(null); }}
            workout={workout}
            ftp={ftp}
            day={addTo}
            favorite={favorites.includes(libraryId(workout.id))}
            onFavorite={favorite}
            onRide={onRide}
            onAdd={onAdd}
            onSchedule={onSchedule}
            onSimilar={(w) => {
              setSelected(null);
              onAlternatives(w);
            }}
            onEdit={onMake}
            onRemove={async (w) =>
              (await ask("Remove this workout and its dates?\n\nRides stay.", "Remove")) && onRemove(w.id)
            }
            onClose={() => setSelected(null)}
          />
        )}
      </div>
      {generating && <Generate onBuild={onBuild} onClose={() => setGenerating(false)} />}
    </>
  );
}
