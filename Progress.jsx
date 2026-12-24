// "Your progress": one page for the phone and the desktop, from the rides (progress.mjs).
import React, { useMemo, useState } from "react";
import { Chart, shortDate } from "./Chart.jsx";
import { Head, Tabs } from "./Desk.jsx";
import { bestsSince, firstDay, ftpSteps, levelChanges, pulseTrend, SPANS } from "./progress.mjs";
import "./progress.css";
import { findWorkout } from "./training.mjs";
import { useDigests } from "./useDigests.js";

const signed = (n, digits = 0) => (n > 0 ? "+" : n < 0 ? "−" : "±") + Math.abs(n).toFixed(digits);

function Part({ title, value, unit, note, children }) {
  return (
    <section className="progress-part">
      <h2>{title}</h2>
      {value != null && (
        <p className="progress-now">
          <span>
            <b>{value}</b> {unit}
          </span>
          {note && <span>{note}</span>}
        </p>
      )}
      {children}
    </section>
  );
}

export default function Progress({ desk, logs, library, profile, levels, lost, today }) {
  const [span, setSpan] = useState("season");
  const { digests, left } = useDigests(logs);
  const rides = useMemo(
    () =>
      logs
        .filter((log) => log.dateLabel <= today)
        .sort((a, b) => a.start - b.start)
        .map((log) => ({ log, workout: findWorkout(library, log.workoutId), digest: digests[log.id] })),
    [logs, library, today, left],
  );
  const first = rides[0]?.log.dateLabel;
  const start = firstDay(span, today);
  const from = first > start ? first : start;
  const found = useMemo(
    () =>
      first && {
        ftp: ftpSteps(rides, profile.ftp, from, today),
        ...(!left && {
          bests: bestsSince(rides, from),
          levels: levelChanges(rides, profile, levels, lost, from),
          pulse: pulseTrend(rides, profile.ftp, from, today),
        }),
      },
    [rides, profile, levels, lost, from, today, left],
  );
  const date = (day) => shortDate(day, today);
  // "in 3 months", unless the rider started later.
  const since = from === start ? "in " + SPANS.find(([id]) => id === span)[1] : "since " + (first && date(first));
  const view = <Tabs label="Time" value={span} options={SPANS} onChange={setSpan} />;

  function parts() {
    const { ftp, bests, pulse } = found;
    const gain = profile.ftp - ftp[0].value;
    const weaker = found.levels?.some(({ change }) => change < 0);
    const beats = pulse?.now && Math.round(pulse.now);
    const change = pulse?.before && beats - Math.round(pulse.before.value);
    return (
      <div className="progress-parts">
        <div>
          <Part title="FTP" value={profile.ftp} unit="W" note={gain ? `${signed(gain)} W ${since}` : first < today && "The same " + since}>
            {ftp.length > 1 && from < today && (
              <Chart
                key={span}
                label="FTP"
                from={from}
                today={today}
                steps
                points={ftp.at(-1).day === today ? ftp : [...ftp, { day: today, value: profile.ftp }]}
                text={({ day, value }) => [value + " W", day === today ? "today" : "since " + date(day)]}
              />
            )}
          </Part>
          {pulse && (
            <Part
              title={`Heart rate at ${pulse.watts} W`}
              value={beats}
              unit="bpm"
              note={change != null && (Math.abs(change) < 2 ? "About the same " + since : `${Math.abs(change)} ${change < 0 ? "lower" : "higher"} ${since}`)}
            >
              {pulse.now === null ? (
                <p className="progress-soft">Needs three easy rides in four weeks.</p>
              ) : (
                <Chart
                  key={span}
                  label={`Heart rate at ${pulse.watts} W`}
                  from={from}
                  today={today}
                  dots={pulse.dots}
                  points={pulse.line}
                  text={({ day, value }) => [Math.round(value) + " bpm", date(day)]}
                />
              )}
            </Part>
          )}
        </div>
        {left > 0 ? (
          <p className="progress-soft" role="status">
            Reading rides… {logs.length - left} of {logs.length}
          </p>
        ) : (
          <div>
            <Part title="Levels">
              <ul>
                {found.levels.map(({ kind, name, level, change, ridden }) => (
                  <li key={kind} className={ridden ? "" : "progress-guess"}>
                    <span className="progress-name">{name}</span>
                    <span className="progress-bar" aria-hidden="true">
                      <i style={{ width: level * 10 + "%" }} />
                      {change !== 0 && <u style={{ left: Math.max(0, Math.min(10, level - change)) * 10 + "%" }} />}
                    </span>
                    <b>{level.toFixed(1)}</b>
                    <small>{!ridden ? "Estimate" : change ? signed(change, 1) : "–"}</small>
                  </li>
                ))}
              </ul>
              {weaker && (lost || gain > 0) && (
                <p className="progress-soft">{lost ? "Time off" : "A higher FTP"} lowers levels.</p>
              )}
            </Part>
            {bests.length > 0 && (
              <Part title="Best powers">
                <ul>
                  {bests.map(({ name, now, ever }) => (
                    <li key={name}>
                      <span>{name}</span>
                      <small className="progress-best">
                        {now?.watts === ever.watts
                          ? (from > first ? "Best, " : "") + date(now.day)
                          : `Best ${ever.watts} W, ${date(ever.day)}`}
                      </small>
                      <b>{now ? now.watts + " W" : "–"}</b>
                    </li>
                  ))}
                </ul>
              </Part>
            )}
          </div>
        )}
      </div>
    );
  }
  const page = found ? parts() : <p className="progress-soft">Starts with the first ride.</p>;
  return desk ? (
    <>
      <Head title="Progress">{found && view}</Head>
      <div className="progress">{page}</div>
    </>
  ) : (
    <div className="progress">
      {found && view}
      {page}
    </div>
  );
}
