// Progress: one page for the phone and the desktop, from the rides (progress.mjs).
import React, { useMemo, useState } from "react";
import { Chart, Columns, Curve, shortDate } from "./Chart.jsx";
import { Head, Tabs } from "./Desk.jsx";
import { ZONES } from "./IntervalProfileChart";
import { addDaysStr, daysBetween } from "./planner.mjs";
import {
  bestsSince,
  firstDay,
  fitnessDays,
  formName,
  ftpSteps,
  levelChanges,
  moved,
  periods,
  PULSE_TOPS,
  pulseTrend,
  pulseZonesSince,
  SPANS,
  split,
  zonesSince,
} from "./progress.mjs";
import "./progress.css";
import { findWorkout } from "./training.mjs";
import { runText } from "./PlanFields.jsx";
import { raceTimes, SPORTS } from "./sports.mjs";
import { kindOf, unitOf } from "./totals.mjs";
import { useDigests } from "./useDigests.js";
import { useFitness } from "./useFitness.js";

const signed = (n, digits = 0) => (n > 0 ? "+" : n < 0 ? "−" : "±") + Math.abs(n).toFixed(digits);

const HARDNESS = ["Easy", "Moderate", "Hard"];
const POWER_ZONES = ["Recovery", "Endurance", "Tempo and sweet spot", "Threshold", "VO₂ max", "Anaerobic", "Sprint"];
const total = (list) => list.reduce((a, b) => a + b, 0);
const hours = (seconds) => (seconds < 3570 ? Math.round(seconds / 60) + " min" : (seconds / 3600).toFixed(1) + " h");

function Part({ title, value, unit, note, extra, children }) {
  return (
    <section className="progress-part">
      <header>
        <h2>{title}</h2>
        {extra}
      </header>
      {(value != null || note) && (
        <p className="progress-now">
          {value != null && (
            <span>
              <b>{value}</b> {unit}
            </span>
          )}
          {note && <span>{note}</span>}
        </p>
      )}
      {children}
    </section>
  );
}

/** Two parts in a row, or one in all of it. */
const Pair = ({ children }) => <div className="progress-pair">{children}</div>;

/** What the colors are. */
const Legend = ({ parts }) => (
  <p className="progress-now progress-split">
    {parts.map(([color, name, value]) => (
      <span key={name}>
        <i className={"part-" + color} /> {name} {value && <b>{value}</b>}
      </span>
    ))}
  </p>
);

/** A share of the time for each zone. */
function Zones({ rows }) {
  const all = total(rows.map(({ seconds }) => seconds));
  return (
    <ul>
      {rows.map(({ name, seconds, color }) => (
        <li key={name}>
          <span className="progress-name">{name}</span>
          <span className="progress-bar" aria-hidden="true">
            <i style={{ width: (100 * seconds) / all + "%", background: color }} />
          </span>
          <b>{Math.round((100 * seconds) / all)}%</b>
          <small>{hours(seconds)}</small>
        </li>
      ))}
    </ul>
  );
}

export default function Progress({ desk, logs, library, profile, levels, lost, today, elsewhere, intervalsKey }) {
  const [span, setSpan] = useState("season");
  const [signal, setSignal] = useState("power");
  const [sport, setSport] = useState("run");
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
  // Fitness and load are of everything, and the rest is of the rides in Aero.
  const began = useMemo(() => [first, ...elsewhere.map(({ day }) => day)].filter((day) => day && day <= today).sort()[0], [first, elsewhere, today]);
  const loadFrom = began > start ? began : start;
  const known = useFitness(intervalsKey, began && loadFrom, today);
  const load = useMemo(() => {
    if (!began || known === undefined) return null;
    const days = fitnessDays(logs, elsewhere, known, loadFrom, today);
    if (!days.some(({ fitness }) => fitness >= 0.5)) return null;
    const sum = (list) => Math.round(total(list.map((day) => day.load)));
    const weeks = (days.length - 7) / 7;
    return {
      days,
      week: sum(days.slice(-7)),
      usual: weeks >= 2 && Math.round(sum(days.slice(0, -7)) / weeks),
      bars: periods(loadFrom, today, began).map(({ day, end }) => ({ day, end, parts: [sum(days.filter((d) => d.day >= day && d.day <= end))] })),
    };
  }, [logs, elsewhere, known, loadFrom, today]);
  const found = useMemo(
    () =>
      first && {
        ftp: ftpSteps(rides, profile.ftp, from, today),
        ...(!left && {
          bests: bestsSince(rides, from),
          levels: levelChanges(rides, profile, levels, lost, from),
          pulse: pulseTrend(rides, profile.ftp, from, today),
          zones: zonesSince(rides, from),
          beats: profile.maxHr ? pulseZonesSince(rides, from, profile.maxHr) : [],
          bars: periods(from, today, first).map(({ day, end }) => ({ day, end, parts: split(zonesSince(rides, day, end)).map((s) => s / 3600) })),
        }),
      },
    [rides, profile, levels, lost, from, today, left],
  );
  // What runs and swims there are, each with its weeks.
  const distances = useMemo(
    () =>
      Object.keys(SPORTS).flatMap((sport) => {
        const list = elsewhere.filter((a) => kindOf(a) === sport);
        const all = moved(list, sport, loadFrom, today);
        if (!all.meters) return [];
        const before = moved(list, sport, loadFrom, addDaysStr(today, -7)).meters;
        const weeks = daysBetween(loadFrom, today) / 7 - 1;
        return {
          sport,
          longest: all.longest,
          week: moved(list, sport, addDaysStr(today, -6), today).meters,
          usual: weeks >= 2 && before / weeks,
          bars: periods(loadFrom, today, began).map(({ day, end }) => ({ day, end, parts: [moved(list, sport, day, end).meters] })),
        };
      }),
    [elsewhere, loadFrom, began, today],
  );
  const date = (day) => shortDate(day, today);
  // "in 3 months", unless the rider started later.
  const sinceDay = (day) => (day > start ? "since " + date(day) : "in " + SPANS.find(([id]) => id === span)[1]);
  const since = first && sinceDay(first);
  const view = <Tabs label="Time" value={span} options={SPANS} onChange={setSpan} />;

  // A week by its first day, a month and a year by their name.
  const long = (bar) => bar.end > addDaysStr(bar.day, 6);
  const called = (bar, short) => {
    if (!long(bar)) return short ? shortDate(bar.day, bar.day) : `${date(bar.day)} – ${date(bar.end)}`;
    if (bar.end > addDaysStr(bar.day, 31)) return bar.day.slice(0, 4);
    const month = new Date(bar.day + "T12:00:00");
    if (short) return month.getMonth() ? month.toLocaleDateString(undefined, { month: "short" }) : bar.day.slice(0, 4);
    return month.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  };
  // For a cyclist only with runs, and a race that they typed in.
  const races = profile.runPace > 0 && (["run", "tri"].includes(profile.sport) || (!!profile.runRace && distances.some(({ sport }) => sport === "run")));
  const named = (bars) => bars.map((bar) => ({ ...bar, name: called(bar, true) }));

  /** Fitness and form of the days. */
  function formParts() {
    const { days } = load;
    const now = days.at(-1);
    const gain = Math.round(now.fitness) - Math.round(days[0].fitness);
    const formed = days.filter(({ form }) => form !== null);
    // A line of years doesn't need every day.
    const step = Math.ceil(days.length / 370);
    const thin = (list) => list.filter((_, i) => (list.length - 1 - i) % step === 0);
    const line = (list, of) => thin(list).map((day) => ({ day: day.day, value: day[of] }));
    return (
      <Pair>
        <Part title="Fitness" value={Math.round(now.fitness)} note={days.length > 7 && `${signed(gain)} ${sinceDay(began)}`}>
          {days.length > 7 && (
            <Chart key={span} label="Fitness" from={loadFrom} today={today} points={line(days, "fitness")} text={({ day, value }) => [Math.round(value), date(day)]} />
          )}
        </Part>
        <Part title="Form" value={now.form === null ? null : signed(now.form)} note={now.form === null ? "6 weeks needed" : formName(now)}>
          {formed.length > 7 && (
            <Chart
              key={span}
              label="Form"
              from={loadFrom}
              today={today}
              zero
              points={line(formed, "form")}
              text={({ day, value }) => [signed(value), `${formName(days.find((d) => d.day === day))}, ${date(day)}`]}
            />
          )}
        </Part>
      </Pair>
    );
  }

  function distancePart() {
    const { longest, week, usual, bars, sport: shown } = distances.find((d) => d.sport === sport) ?? distances[0];
    const [unit, length] = unitOf(shown, profile.imperial);
    const far = (meters) => {
      const n = meters / length;
      return (n < 100 && shown !== "swim" ? Math.round(n * 10) / 10 : Math.round(n)).toLocaleString();
    };
    return (
      <Part
        title={shown === "run" ? "Running" : "Swimming"}
        value={far(week)}
        unit={unit}
        note={"7 days" + (usual ? `, ${far(usual)} on average` : "")}
        extra={distances.length > 1 && <Tabs label="Sport" value={shown} options={distances.map(({ sport }) => [sport, SPORTS[sport]])} onChange={setSport} />}
      >
        {bars.length > 1 && (
          <Columns
            key={span + shown}
            label={SPORTS[shown] + " distance"}
            bars={named(bars.map((bar) => ({ ...bar, parts: [bar.parts[0] / length] })))}
            text={(bar) => [`${far(bar.parts[0] * length)} ${unit}`, called(bar)]}
          />
        )}
        <p className="progress-soft">
          Longest {far(longest)} {unit}
        </p>
      </Part>
    );
  }

  const racesPart = () => (
    <Part title="Race times" note={"From " + runText(profile)}>
      <ul>
        {raceTimes(profile).map(([name, time, pace]) => (
          <li key={name}>
            <span>{name}</span>
            <small className="progress-best">{pace}</small>
            <b>{time}</b>
          </li>
        ))}
      </ul>
    </Part>
  );
  const runs = (distances.length > 0 || races) && (
    <Pair>
      {distances.length > 0 && distancePart()}
      {races && racesPart()}
    </Pair>
  );

  function loadPart() {
    const { week, usual, bars } = load;
    return (
      <Part title="Load" value={week} unit="TSS" note={"7 days" + (usual ? `, ${usual} on average` : "")}>
        {bars.length > 1 && (
          <Columns key={span} label="Load" bars={named(bars)} text={(bar) => [bar.parts[0] + " TSS", called(bar)]} />
        )}
      </Part>
    );
  }

  const share = (list) => list.map((part) => Math.round((100 * part) / (total(list) || 1)));

  /** The hours by intensity. */
  function intensityPart() {
    const { zones, bars } = found;
    const parts = share(split(zones));
    return (
      <Part title="Intensity">
        <Legend parts={HARDNESS.map((name, i) => [i, name, parts[i] + "%"])} />
        <Columns
          key={span}
          label="Hours by intensity"
          unit=" h"
          bars={named(bars)}
          text={(bar) => [hours(total(bar.parts) * 3600), `${share(bar.parts).join(" / ")}%, ${called(bar)}`]}
        />
      </Part>
    );
  }

  function zonePart() {
    const { zones, beats } = found;
    const heart = signal === "pulse" ? total(beats) > 0 : !total(zones);
    const tops = PULSE_TOPS.map((pct) => Math.ceil((profile.maxHr * pct) / 100));
    const rows = heart
      ? beats.map((seconds, i) => ({ seconds, name: `Z${i + 1} ${i ? tops[i - 1] + (i < 4 ? "–" + (tops[i] - 1) : "+") : "<" + tops[0]}`, color: ZONES[i + 1].color }))
      : zones.map((seconds, i) => ({ seconds, name: POWER_ZONES[i], color: ZONES[i + 1].color }));
    return (
      <Part
        title="Time in zone"
        extra={
          total(zones) > 0 && total(beats) > 0 && (
            <Tabs label="Zones of" value={signal} options={[["power", "Power"], ["pulse", "Heart rate"]]} onChange={setSignal} />
          )
        }
      >
        <Zones rows={rows} />
      </Part>
    );
  }

  function levelPart(gain) {
    const weaker = found.levels.some(({ change }) => change < 0);
    return (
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
        {weaker && (lost || gain > 0) && <p className="progress-soft">{lost ? "Time off" : "A higher FTP"} lowers levels.</p>}
      </Part>
    );
  }

  /** The curve, and beside it the best power for five times. */
  function curvePart() {
    const { bests } = found;
    const listed = bests.filter((best) => best.listed);
    return (
      <Part title="Power curve">
        <div className="progress-both">
          {bests.length > 1 && (
            <div>
              {span !== "all" && <Legend parts={[["now", SPANS.find(([id]) => id === span)[1]], ["ever", "Best"]]} />}
              <Curve
                key={span}
                label="Power curve"
                rows={bests}
                text={({ name, now, ever }) => [
                  (now ?? ever).watts + " W",
                  name + (now?.watts === ever.watts ? ", best" : now ? `, best ${ever.watts} W` : ", " + date(ever.day)),
                ]}
              />
            </div>
          )}
          {listed.length > 0 && (
            <ul>
              {listed.map(({ name, now, ever }) => (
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
          )}
        </div>
      </Part>
    );
  }

  function ftpPart(gain) {
    const { ftp } = found;
    return (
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
    );
  }

  function pulsePart() {
    const { pulse } = found;
    const beats = pulse.now && Math.round(pulse.now);
    const change = pulse.before && beats - Math.round(pulse.before.value);
    const name = `Heart rate at ${pulse.watts} W`;
    return (
      <Part
        title={name}
        value={beats}
        unit="bpm"
        note={
          pulse.now === null
            ? "3 easy rides in 4 weeks needed"
            : change != null && (Math.abs(change) < 2 ? "About the same " + since : `${Math.abs(change)} ${change < 0 ? "lower" : "higher"} ${since}`)
        }
      >
        {pulse.now !== null && (
          <Chart
            key={span}
            label={name}
            from={from}
            today={today}
            dots={pulse.dots}
            points={pulse.line}
            text={({ day, value }) => [Math.round(value) + " bpm", date(day)]}
          />
        )}
      </Part>
    );
  }

  function parts() {
    const { ftp, bests, pulse, zones, beats } = found;
    const gain = profile.ftp - ftp[0].value;
    return (
      <>
        <Pair>
          {load && loadPart()}
          {left > 0 ? (
            <p className="progress-soft" role="status">
              Reading rides… {logs.length - left} of {logs.length}
            </p>
          ) : (
            total(zones) > 0 && intensityPart()
          )}
        </Pair>
        {profile.sport !== "run" && runs}
        {!left && (
          <>
            {bests.length > 0 && curvePart()}
            <Pair>
              {total(zones) + total(beats) > 0 && zonePart()}
              {levelPart(gain)}
            </Pair>
          </>
        )}
        <Pair>
          {ftpPart(gain)}
          {pulse && pulsePart()}
        </Pair>
      </>
    );
  }
  const page = (
    <>
      {profile.sport === "run" && runs}
      {load && formParts()}
      {found ? (
        parts()
      ) : (
        <>
          {load && loadPart()}
          {profile.sport !== "run" && runs}
          {!load && !runs && <p className="progress-soft">Nothing yet</p>}
        </>
      )}
    </>
  );
  return desk ? (
    <>
      <Head title="Progress">{began && view}</Head>
      <div className="progress">{page}</div>
    </>
  ) : (
    <div className="progress">
      {began && view}
      {page}
    </div>
  );
}
