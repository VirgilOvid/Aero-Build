// The Library screen of the Android app: search, filters and short cards.
import React, { useRef, useState } from "react";
import { CalendarPlus, Heart, Search, Shuffle, Trash2 } from "lucide-react";
import { MoreOnScroll, Sheet } from "./AndroidShell";
import { span, title } from "./Desk.jsx";
import { atPosition, offPosition, rangeText, sliderPosition, sliders } from "./filters.mjs";
import { ZONES } from "./IntervalProfileChart";
import { PowerChart } from "./PowerChart.jsx";
import { Choice, Group, Length, Picks, Row, Slide, Switch } from "./Menu.jsx";
import { shortDay } from "./MobileDialogs.jsx";
import { libraryId } from "./search.mjs";
import { workoutKcal } from "./training.mjs";
import { batchText, STYLES, useBuilder } from "./useBuilder.js";

const kinds = ["Similar", "Different style", "Easier", "Harder", "Shorter", "Longer"];
const sorts = [
  ["level", "Lowest level"],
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

function Card({ workout, ftp, favorite, addTo, onRide, onSchedule, onFavorite, onAlternatives, onRemove }) {
  const [w, setLength] = useState(workout);
  const zone = ZONES[w.zone];
  return (
    <article className="workout-card" data-workout-seconds={w.durationSec}>
      <div className="card-head">
        <h3>{title(w)}</h3>
        <Length workout={w} onChange={setLength} />
      </div>
      <p className="menu-note">
        <i className="zone-dot" style={{ background: zone.color }} />
        {w.brief || span(w.durationMin)} • {workoutKcal(w, ftp)} kcal • Level {w.level}
      </p>
      <PowerChart intervals={w.intervals} ftp={ftp} height={112} />
      <div className="card-actions">
        <button type="button" onClick={() => onRide(w)}>
          {addTo ? "Add to " + addTo : "Ride now"}
        </button>
        {!addTo && (
          <button type="button" className="round-button" aria-label={"Schedule " + title(w)} onClick={() => onSchedule(w)}>
            <CalendarPlus size={20} />
          </button>
        )}
        <button type="button" className="round-button" aria-label={"Workouts like " + title(w)} onClick={() => onAlternatives(w)}>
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

const toggled = (list, id) => (list.includes(id) ? list.filter((one) => one !== id) : [...list, id]);
const counted = (n) => n + (n === 1 ? " workout" : " workouts");

function Filters({ f, fullCatalog, count, onClose, importing, onFiles }) {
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
        <Picks
          name="Zones"
          columns={4}
          narrow={2}
          options={Object.values(ZONES).map((z) => [z.id, z.name, z.id === 3 ? 2 : 1])}
          on={(id) => f.zones.includes(id)}
          style={(id) => (f.zones.includes(id) ? { background: ZONES[id].color } : undefined)}
          onPick={(id) => f.setZones((old) => (old.includes(id) ? old.filter((one) => one !== id) : [...old, id]))}
        />
        <Choice label="Sort by" value={f.sort} options={sorts} onChange={f.setSort} />
        <Choice label="Style" value={f.style} options={STYLES} onChange={f.setStyle} />
        <Choice label="Source" value={f.source} options={fullCatalog ? sources : sources.filter(([id]) => id !== "Domestique")} onChange={f.setSource} />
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

function Builder({ builder, onBuild, onClose }) {
  return (
    <Sheet
      label="Generate workouts"
      onClose={onClose}
      footer={
        <button
          onClick={() => {
            onClose();
            onBuild(builder.want);
          }}
        >
          Generate
        </button>
      }
    >
      <div className="menu-rows">
        {builder.fields.map(([label, value, options, onChange]) => (
          <Choice key={label} label={label} value={value} options={options} onChange={onChange} />
        ))}
      </div>
    </Sheet>
  );
}

export default function MobileLibrary({
  list,
  fullCatalog,
  shown,
  onMore,
  search,
  setSearch,
  summary,
  message,
  problem,
  filters,
  filterCount,
  batch,
  onBuild,
  onCloseBatch,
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
  const [open, setOpen] = useState("");
  const builder = useBuilder();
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
          <Picks
            name="Kind"
            columns={3}
            options={kinds.map((kind) => [kind, kind])}
            on={(kind) => kind === alternatives.kind}
            onPick={(kind) => onAlternatives(alternatives.anchor, kind)}
          />
        </div>
      ) : batch ? (
        <div className="menu-rows">
          <Row label={batchText(batch)} note={counted(list.length)}>
            <button type="button" className="menu-action" onClick={() => onBuild(batch)}>
              Again
            </button>
            <button type="button" className="menu-action" onClick={onCloseBatch}>
              Back
            </button>
          </Row>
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
            <button type="button" aria-pressed={filterCount > 0} onClick={() => setOpen("filters")}>
              Filters{filterCount ? " • " + filterCount : ""}
            </button>
          </div>
          <div className="library-count">
            <p className="menu-status" role="status">
              {importing ? "Loading workouts…" : counted(list.length)}
              {summary && " • " + summary}
            </p>
            <button type="button" className="menu-action" onClick={() => setOpen("builder")}>
              Generate
            </button>
          </div>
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
          {alternatives ? "None" : "No matches"}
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
            favorite={favorites.includes(libraryId(w.id))}
            addTo={addTo && shortDay(addTo)}
            onRide={addTo ? onAdd : onRide}
            onSchedule={onSchedule}
            onAlternatives={onAlternatives}
            onFavorite={() => setFavorites((old) => toggled(old, libraryId(w.id)))}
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
      {open === "builder" && <Builder builder={builder} onBuild={onBuild} onClose={() => setOpen("")} />}
      {open === "filters" && (
        <Filters
          f={filters}
          fullCatalog={fullCatalog}
          count={list.length}
          onClose={() => setOpen("")}
          importing={importing}
          onFiles={onFiles}
        />
      )}
    </div>
  );
}
