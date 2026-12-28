// What new workouts to generate in the Library. Each app draws the fields its own way.
import { useState } from "react";
import { objectives } from "./compose.mjs";
import { styles } from "./variety.mjs";

export const STYLES = [["", "Any"], ...styles.map((name) => [name, name])];
const LENGTHS = [30, 45, 60, 75, 90, 105, 120];

/** What was asked for, in a line. */
export const batchText = ({ kind, min, style }) =>
  [objectives[kind][0], min + " min", style].filter(Boolean).join(", ");

/** The fields as [label, value, options, onChange], and what to build. */
export function useBuilder() {
  const [want, setWant] = useState({ kind: "sweet", min: 60, style: "" });
  const set = (values) =>
    setWant((old) => {
      const next = { ...old, ...values };
      const [, , , most, made] = objectives[next.kind];
      return { ...next, min: Math.min(next.min, most), style: made.includes(next.style) ? next.style : "" };
    });
  const [, , , most, made] = objectives[want.kind];
  return {
    want,
    fields: [
      ["Type", want.kind, Object.entries(objectives).map(([id, [name]]) => [id, name]), (kind) => set({ kind })],
      ["Length", want.min, LENGTHS.filter((min) => min <= most).map((min) => [min, min + " min"]), (min) => set({ min: +min })],
      ["Style", want.style, STYLES.filter(([id]) => !id || made.includes(id)), (style) => set({ style })],
    ],
  };
}
