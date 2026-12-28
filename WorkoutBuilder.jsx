import React, { useState } from "react";
import { objectives } from "./compose.mjs";
import { styles } from "./variety.mjs";

export default function WorkoutBuilder({ style, setStyle, onBuild, active, onClose }) {
  const [kind, goal] = useState("sweet");
  const [min, length] = useState(60);
  const max = objectives[kind][3];
  const compatible = !style || objectives[kind][4].includes(style);
  return (
    <section className="aero-style" aria-label="Workout builder">
      <label>
        Effort style{" "}
        <select value={style} onChange={(e) => setStyle(e.target.value)}>
          <option value="">All styles</option>
          {styles.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <label>
        Build for{" "}
        <select
          value={kind}
          onChange={(e) => {
            goal(e.target.value);
            length(Math.min(min, objectives[e.target.value][3]));
          }}
        >
          {Object.entries(objectives).map(([k, [title]]) => (
            <option key={k} value={k}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <select aria-label="Workout length" value={min} onChange={(e) => length(+e.target.value)}>
        {[30, 45, 60, 75, 90, 105, 120]
          .filter((t) => t <= max)
          .map((t) => (
            <option key={t} value={t}>
              {t} min
            </option>
          ))}
      </select>
      <button type="button" className="btn" disabled={!compatible} onClick={() => onBuild(kind, min)}>
        {active ? "Generate again" : "Generate workouts"}
      </button>
      {active && (
        <button type="button" className="btn" onClick={onClose}>
          All workouts
        </button>
      )}
      {!compatible && <small>Choose another style for {objectives[kind][0]}.</small>}
      {active && (
        <small role="status">
          {active.rows.length
            ? active.rows.length + " generated · " + objectives[active.kind][0] + " · " + active.min + " min"
            : "No eligible workouts. Try another length or style."}
        </small>
      )}
    </section>
  );
}
