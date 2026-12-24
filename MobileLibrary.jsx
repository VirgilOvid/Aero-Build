// The Library screen of the Android app: search, filters and short cards.
import React, { useRef, useState } from "react";
import { CalendarPlus, Heart, Search, Shuffle, Trash2 } from "lucide-react";
import { MoreOnScroll, Sheet } from "./AndroidShell";
import { title } from "./Desk.jsx";
import { atPosition, offPosition, rangeText, sliderPosition, sliders } from "./filters.mjs";
import { ZONES } from "./IntervalProfileChart";
import { PowerChart } from "./PowerChart.jsx";
import { Choice, Group, Row, Slide, Switch } from "./Menu.jsx";
import { shortDay } from "./MobileDialogs.jsx";
import { workoutKcal } from "./training.mjs";

const kinds = ["Similar", "Easier", "Harder", "Shorter", "Longer"];
const sorts = [
  ["recommended", "Best match"],
  ["shortest", "Shortest"],
  ["tss", "Highest TSS"],
  ["if", "Hardest"],
];
const sources = [
  ["", "All"],
  ["Aero", "Aero"],
  ["Domestique", "Domestique"],
  ["Trainer tests", "Trainer tests"],
  ["Local", "Imported"],
];

function Card({ workout: w, ftp, favorite, addTo, onRide, onSchedule, onFavorite, onAlternatives, onRemove }) {
  const zone = ZONES[w.zone];
  return (
    <article className="workout-card" data-workout-seconds={w.durationSec}>
      <h3>{title(w)}</h3>
      <p className="menu-note">
        <i className="zone-dot" style={{ background: zone.color }} />
        {w.durationMin} min • {workoutKcal(w, ftp)} kcal • Level {w.level}
      </p>
      <PowerChart intervals={w.intervals} ftp={ftp} height={112} />
      <div className="card-actions">
        <button type="button" onClick={onRide}>
          {addTo ? "Add to " + addTo : "Ride now"}
        </button>
        {!addTo && (
          <button type="button" className="round-button" aria-label={"Schedule " + title(w)} onClick={onSchedule}>
            <CalendarPlus size={20} />
          </button>
        )}
        <button type="button" className="round-button" aria-label={"Workouts like " + title(w)} onClick={onAlternatives}>
          <Shuffle size={20} />
        </button>
        <button
          type="button"
          className="round-button"
          aria-label={"Favorite " + title(w)}
          aria-pressed={favorite}
          onClick={onFavorite}
        >
          <Heart size={20} fill={favorite ? "currentColor" : "none"} />
        </button>
        {onRemove && (
          <button type="button" className="round-button" aria-label={"Remove " + title(w)} onClick={onRemove}>
            <Trash2 size={20} />
          </button>
        )}
      </div>
    </article>
  );
}

const counted = (n) => n + (n === 1 ? " workout" : " workouts");

function Filters({ f, count, onClose, importing, onFiles }) {
  const picker = useRef(null);
  return (
    <Sheet label="Filters" onClose={onClose} footer={<button onClick={onClose}>Show {counted(count)}</button>}>
      <div className="menu-rows">
        {Object.entries(sliders).map(([id, def]) => (
          <Slide
            key={id}
            label={{ minutes: "Duration", level: "Level", tss: "Stress (TSS)" }[id]}
            text={f.ranges[id] ? rangeText(id, f.ranges[id]) : "Any"}
            value={sliderPosition(id, f.ranges[id])}
            min={offPosition(id)}
            max={def.last}
            step={def.step}
            onChange={(value) =>
              f.setRanges(({ [id]: _, ...rest }) =>
                value < def.first ? rest : { ...rest, [id]: atPosition(id, value) },
              )
            }
          />
        ))}
        <div className="zone-picks" role="group" aria-label="Zones">
          {Object.values(ZONES).map((z) => {
            const on = f.zones.includes(z.id);
            return (
              <button
                key={z.id}
                type="button"
                className="chip"
                aria-pressed={on}
                style={on ? { background: z.color } : undefined}
                onClick={() => f.setZones((old) => (on ? old.filter((id) => id !== z.id) : [...old, z.id]))}
              >
                {z.name}
              </button>
            );
          })}
        </div>
        <Choice label="Sort by" value={f.sort} options={sorts} onChange={f.setSort} />
        <Choice label="Source" value={f.source} options={sources} onChange={f.setSource} />
        <Switch label="Favorites" checked={f.favorites} onChange={f.setFavorites} />
        <Switch label="Suggested today" checked={f.matches} onChange={f.setMatches} />
        <Row label="Clear filters" tone="danger" onClick={f.clear} />
      </div>
      <Group title="Add workouts">
        <Row
          label="Import files"
          note="ZWO, ERG or MRC"
          disabled={importing}
          onClick={() => picker.current.click()}
        />
        {/* Android has no file type for these, so its picker would grey them out. */}
        <input
          type="file"
          multiple
          hidden
          ref={picker}
          onChange={(e) => {
            if (!e.target.files.length) return;
            // The result shows in the library, behind this sheet.
            onFiles([...e.target.files]);
            onClose();
            e.target.value = "";
          }}
        />
      </Group>
    </Sheet>
  );
}

export default function MobileLibrary({
  list,
  shown,
  onMore,
  search,
  setSearch,
  summary,
  message,
  problem,
  filters,
  filterCount,
  alternatives,
  onAlternatives,
  onCloseAlternatives,
  importing,
  onFiles,
  onRemove,
  favorites,
  setFavorites,
  ftp,
  onRide,
  onSchedule,
  addTo,
  onAdd,
  onCancelAdd,
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="library">
      {addTo && (
        <div className="menu-rows">
          <Row label={"Add to " + shortDay(addTo)}>
            <button type="button" className="menu-action" onClick={onCancelAdd}>
              Cancel
            </button>
          </Row>
        </div>
      )}
      {alternatives ? (
        <div className="menu-rows">
          <Row label={"Like " + title(alternatives.anchor)} note={counted(list.length)}>
            <button type="button" className="menu-action" onClick={onCloseAlternatives}>
              Back
            </button>
          </Row>
          <div className="chip-row" role="group" aria-label="Kind">
            {kinds.map((kind) => (
              <button
                key={kind}
                type="button"
                className="chip"
                aria-pressed={alternatives.kind === kind}
                onClick={() => onAlternatives(alternatives.anchor, kind)}
              >
                {kind}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="library-search">
            <label>
              <Search size={20} />
              <input
                type="search"
                enterKeyHint="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
                aria-label="Search workouts"
                maxLength={250}
                placeholder="45 min threshold"
              />
            </label>
            <button type="button" aria-pressed={filterCount > 0} onClick={() => setOpen(true)}>
              Filters{filterCount ? " • " + filterCount : ""}
            </button>
          </div>
          <p className="menu-status" role="status">
            {importing ? "Loading workouts…" : counted(list.length)}
            {summary && " • " + summary}
          </p>
          {message && (
            <p role="status" className="menu-status">
              {message}
            </p>
          )}
          {problem && (
            <p role="alert" className="menu-alert">
              {problem}
            </p>
          )}
        </>
      )}
      {!list.length && (
        <p className="menu-status">
          {alternatives ? "None. Try Similar." : "No workouts match."}
          {!alternatives && filterCount > 0 && (
            <button type="button" className="menu-action" onClick={filters.clear}>
              Clear filters
            </button>
          )}
        </p>
      )}
      <div className="workout-cards">
        {list.slice(0, shown).map((w) => (
          <Card
            key={w.id}
            workout={w}
            ftp={ftp}
            favorite={favorites.includes(w.id)}
            addTo={addTo && shortDay(addTo)}
            onRide={() => (addTo ? onAdd(w) : onRide(w))}
            onSchedule={() => onSchedule(w)}
            onAlternatives={() => onAlternatives(w)}
            onFavorite={() =>
              setFavorites((old) => (old.includes(w.id) ? old.filter((id) => id !== w.id) : [...old, w.id]))
            }
            onRemove={
              w.source === "Local" &&
              (() => {
                if (confirm("Remove this workout and its dates? Rides stay.")) onRemove(w.id);
              })
            }
          />
        ))}
      </div>
      {shown < list.length && <MoreOnScroll key={shown} onReach={onMore} />}
      {open && (
        <Filters
          f={filters}
          count={list.length}
          onClose={() => setOpen(false)}
          importing={importing}
          onFiles={onFiles}
        />
      )}
    </div>
  );
}
