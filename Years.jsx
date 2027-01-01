// Everything the rider did, on both calendars: a row for each year, and a bar for each month.
import React, { useMemo } from "react";
import { sameRide } from "./outside.mjs";
import { notIn, years } from "./past.mjs";
import { usePast } from "./pastStore.mjs";
import { timeSpan } from "./PlanFields.jsx";
import "./years.css";

const LETTERS = Array.from({ length: 12 }, (_, i) => new Date(2024, i, 15).toLocaleDateString(undefined, { month: "narrow" }));
const called = (month) => new Date(month + "-15T12:00:00").toLocaleDateString(undefined, { month: "long", year: "numeric" });
const hours = (seconds) => (seconds < 3570 ? timeSpan(seconds) : Math.round(seconds / 3600).toLocaleString() + " h");

/** `onOpen` gets a month such as "2026-12". */
export function Years({ logs, activities, today, onOpen }) {
  const { loading } = usePast();
  const rows = useMemo(
    () => years([...logs.map(({ dateLabel: day, seconds }) => ({ day, seconds })), ...notIn(logs, activities, sameRide)], today),
    [logs, activities, today],
  );
  const most = Math.max(1, ...rows.flatMap(({ months }) => months.map(({ seconds }) => seconds)));
  return (
    <div className="years">
      <div className="years-head" aria-hidden="true">
        <span />
        {LETTERS.map((letter, i) => (
          <span key={i}>{letter}</span>
        ))}
        <span />
      </div>
      {rows.map(({ year, months, seconds, count }) => (
        <div key={year} className="years-row" role="group" aria-label={String(year)}>
          <b>{year}</b>
          {months.map((month) => {
            const what = `${called(month.month)}: ${month.count ? `${timeSpan(month.seconds)}, ${month.count}×` : "nothing"}`;
            return (
              <button key={month.month} type="button" aria-label={what} title={what} disabled={month.month > today.slice(0, 7)} onClick={() => onOpen(month.month)}>
                {month.count > 0 && <i style={{ height: Math.max(3, (100 * month.seconds) / most) + "%" }} />}
              </button>
            );
          })}
          <p>
            <b>{hours(seconds)}</b>
            <small>{count.toLocaleString()}×</small>
          </p>
        </div>
      ))}
      {loading ? <p className="years-note" role="status">Loading {loading}…</p> : !rows.length && <p className="years-note">Nothing yet</p>}
    </div>
  );
}
