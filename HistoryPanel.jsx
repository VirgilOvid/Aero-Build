// Rides from files and other apps, and what kinds of workouts the rider likes. Settings opens it.
import React, { useEffect, useRef, useState } from "react";
import { ask } from "./Ask.jsx";
import { Sheet } from "./AndroidShell";
import { objectives } from "./compose.mjs";
import { Dialog, Tabs } from "./Desk.jsx";
import { importFiles } from "./historyImport.mjs";
import { Choice, DateRow, Group, Picks, Row, Status, Switch } from "./Menu.jsx";
import { sameRide } from "./outside.mjs";
import { iphone } from "./platform.mjs";
import { analyze, emptyData, validate } from "./riderData.mjs";
import { change } from "./riderStore.mjs";
import { api } from "./services.mjs";
import { partners, pull } from "./sources.mjs";
import { dayKey } from "./training.mjs";
import { styles } from "./variety.mjs";
import "./history.css";

const PAGE = 20;
const LIKES = [
  [-5, "Less"],
  [0, "Neutral"],
  [5, "More"],
];
const liking = (score = 0) => (score > 0.1 ? 5 : score < -0.1 ? -5 : 0);
const shortDate = (key) =>
  new Date(key + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const effort = (seconds) => (seconds >= 60 ? seconds / 60 + " min" : seconds + " s");
const issues = (n) => (n ? n + (n === 1 ? " issue" : " issues") : "");
const sourceOf = (a) => [a.source || "Intervals.icu", a.origin].filter(Boolean).join(" ");

/** An app that needs an agreement with its maker. It only shows where Aero has one. */
function Partner({ name, note, busy, sync }) {
  const [state, set] = useState({});
  const [problem, fail] = useState("");
  async function check(action = "status") {
    try {
      fail("");
      if (action !== "status") await api("partner", { provider: name, action });
      set(await api("partner", { provider: name, action: "status" }));
    } catch (e) {
      fail(e.message);
      set({});
    }
  }
  useEffect(() => {
    check();
  }, []);
  useEffect(() => {
    if (!state.pending) return;
    const timer = setTimeout(() => check(), 1800);
    return () => clearTimeout(timer);
  }, [state]);
  if (!state.configured) return null;
  const on = state.connected || state.pending;
  return (
    <Row label={name} note={problem || (state.pending ? "Waiting for the sign-in" : note)}>
      {state.connected && (
        <button type="button" className="menu-action" disabled={busy} onClick={() => sync(name)}>
          Import
        </button>
      )}
      <button type="button" className="menu-action" disabled={busy} onClick={() => check(on ? "disconnect" : "connect")}>
        {on ? "Disconnect" : "Connect"}
      </button>
    </Row>
  );
}

function Styles({ prefs, save, android }) {
  const [kind, setKind] = useState("sweet");
  const [picked, setStyle] = useState(styles[0]);
  const made = objectives[kind][4];
  const style = made.includes(picked) ? picked : made[0];
  const score = (name) => liking(prefs.scores[kind + "/" + name]);
  const liked = { 5: " · More", "-5": " · Less" };
  const like = (value) => save({ scores: { ...prefs.scores, [kind + "/" + style]: value } });
  return (
    <Group title="Workout styles">
      <Choice
        label="Variety"
        value={prefs.mode}
        options={["Familiar", "Balanced", "Adventurous"].map((mode) => [mode, mode])}
        onChange={(mode) => save({ mode })}
      />
      <Choice label="Type" value={kind} options={Object.entries(objectives).map(([id, [name]]) => [id, name])} onChange={setKind} />
      <Choice label="Style" value={style} options={made.map((name) => [name, name + (liked[score(name)] ?? "")])} onChange={setStyle} />
      {android ? (
        <Picks name="Preference" options={LIKES} on={(value) => value === score(style)} onPick={like} />
      ) : (
        <Row label="Preference">
          <Tabs label="Preference" options={LIKES} value={score(style)} onChange={like} />
        </Row>
      )}
      <Row label="Reset styles" onClick={() => save(emptyData().prefs)} />
    </Group>
  );
}

/** One ride, with every copy of it. */
function Ride({ group, twin, rules, saved, recorded, rule, save }) {
  const { best, items, review } = group;
  const many = items.length > 1;
  const from = (label, key, now, list) =>
    many &&
    list.length > 0 && (
      <Choice
        label={label}
        value={now ?? ""}
        options={[["", "Automatic"], ...list.map((a) => [a.id, sourceOf(a)])]}
        onChange={(id) =>
          save((d) => {
            const next = { ...d.rules };
            for (const a of items) next[a.id] = { ...next[a.id], [key]: a.id === id };
            return { ...d, rules: next };
          })
        }
      />
    );
  const chosen = (key) => items.find((a) => rules[a.id]?.[key])?.id;
  const sampled = items.filter((a) => a.samples?.length);
  return (
    <details className="menu-details">
      <summary>
        <span className="menu-text">
          <span className="menu-label">{best?.name || items[0].name}</span>
          <span className="menu-note">
            {[
              shortDate(items[0].day),
              best ? Math.round(best.seconds / 60) + " min" : "Left out",
              many && items.length + " copies",
              review && "Possible copy",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
      </summary>
      {review && (
        <Row label={"Same ride as " + (twin?.name ?? "another") + "?"}>
          <button type="button" className="menu-action" onClick={() => rule(items[0].id, { merge: review, split: false })}>
            Merge
          </button>
        </Row>
      )}
      {from("Main copy", "primary", chosen("primary"), items)}
      {from("Heart rate from", "heart", chosen("heart"), sampled)}
      {from("Cadence from", "cadence", chosen("cadence"), sampled)}
      {items.map((a) => {
        const r = rules[a.id] || {};
        return (
          <React.Fragment key={a.id}>
            <Row
              label={sourceOf(a)}
              note={[
                a.avgWatts != null && a.avgWatts + " W",
                a.tss != null && a.tss + (a.estimatedFtp ? " TSS (estimate)" : " TSS"),
                recorded(a) && "Also recorded in Aero",
              ]
                .filter(Boolean)
                .join(" · ")}
            />
            <Switch label="Use this ride" checked={!r.exclude} onChange={(on) => rule(a.id, { exclude: !on })} />
            <Switch label="In training load" checked={!r.load} disabled={r.exclude} onChange={(on) => rule(a.id, { load: !on })} />
            <Switch label="In best power" checked={!r.model} disabled={r.exclude} onChange={(on) => rule(a.id, { model: !on })} />
            {(many || r.split) && (
              <Switch label="Separate ride" checked={!!r.split} onChange={(split) => rule(a.id, { merge: null, split })} />
            )}
            {saved[a.id] && (
              <Row
                label="Delete"
                tone="danger"
                onClick={async () =>
                  (await ask("Delete this import?\n\nIt won’t come back with the next one.", "Delete")) &&
                  save((d) => {
                    const { [a.id]: _, ...rides } = d.rides;
                    return { ...d, rides, rules: { ...d.rules, [a.id]: { deleted: true } } };
                  })
                }
              />
            )}
          </React.Fragment>
        );
      })}
    </details>
  );
}

export default function HistoryPanel({ data, groups, ability, logs, close, ftp, icu, android }) {
  const job = useRef(null);
  const files = useRef(null);
  const backups = useRef(null);
  const [message, say] = useState("");
  const [busy, setBusy] = useState(false);
  // The next import begins where the last one ended.
  const [from, setFrom] = useState(
    () =>
      Object.entries(data.sync)
        .filter(([source]) => source !== "Files")
        .map(([, s]) => s.day)
        .sort()[0] ?? dayKey(-89),
  );
  const [day, setDay] = useState(dayKey());
  const [page, setPage] = useState(0);
  const [review, setReview] = useState(false);
  useEffect(() => () => job.current?.abort(), []);

  const save = (fn) => change(fn).catch((e) => say(e.message));
  const rule = (id, patch) => save((d) => ({ ...d, rules: { ...d.rules, [id]: { ...d.rules[id], ...patch } } }));
  const doubtful = groups.filter((g) => g.review || g.items.length > 1);
  const list = (review ? doubtful : groups).slice().reverse();
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const range = shortDate(from) + " – " + shortDate(day);
  const wrongDates = !from || !day || day < from;

  async function run(source, picked) {
    if (job.current) return;
    const { signal } = (job.current = new AbortController());
    setBusy(true);
    say("Importing…");
    try {
      const result = picked
        ? await importFiles(picked, ftp, signal, say)
        : await pull(source, from, day, ftp, icu, signal, say);
      signal.throwIfAborted();
      await change((d) => {
        const rides = { ...d.rides };
        for (const r of result.rides)
          if (!d.rules[r.id]?.deleted && !(d.rides[r.id]?.samples.length && !r.samples.length)) rides[r.id] = r;
        const wellness = [
          ...new Map(
            [...d.wellness, ...(result.wellness || [])].map((x) => [[x.type, x.origin, x.start].join("/"), x]),
          ).values(),
        ];
        return {
          ...d,
          rides,
          wellness,
          sync: { ...d.sync, [source]: { at: Date.now(), from, day, issues: result.errors.length } },
        };
      });
      const count = result.rides.length;
      say([count + (count === 1 ? " ride" : " rides") + " imported", issues(result.errors.length), ...result.errors.slice(0, 4)].filter(Boolean).join(" · "));
      setPage(0);
    } catch (e) {
      say(signal.aborted ? "Cancelled" : e.message);
    } finally {
      setBusy(false);
      job.current = null;
    }
  }

  async function backup() {
    const name = "Aero-history-" + dayKey() + ".json";
    const text = JSON.stringify({ ...data, previous: undefined });
    if (android) {
      try {
        await window.aero.exportFile(name, text);
        await window.aero.saveFile(name);
      } catch (e) {
        say(e.message);
      }
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  async function restore(file) {
    if (!file) return;
    try {
      const next = validate(JSON.parse(await file.text()));
      if (!(await ask("Replace the imported rides and styles on this device?", "Replace"))) return;
      await change((old) => ({ ...next, previous: { ...old, previous: undefined } }));
      say("Restored");
    } catch (e) {
      say(e.message);
    }
  }
  const exclude = async (on) =>
    (await ask((on ? "Leave out" : "Use") + ` all imported rides of ${range}?`, on ? "Leave out" : "Use")) &&
    save((d) => {
      const rules = { ...d.rules };
      for (const a of groups.flatMap((g) => g.items))
        if (a.day >= from && a.day <= day) rules[a.id] = { ...rules[a.id], exclude: on };
      return { ...d, rules };
    });
  const last = (source) => {
    const s = data.sync[source];
    return s && [source === "Files" ? "Last " + shortDate(dayKey(0, s.at)) : "Up to " + shortDate(s.day), issues(s.issues)].filter(Boolean).join(" · ");
  };
  const powers = Object.entries(ability.curve);
  const Frame = android ? Sheet : Dialog;
  const health = android && !iphone;

  return (
    <Frame label="Rider data" wide onClose={() => busy || close()}>
      <div className="rider-data">
        <Styles prefs={data.prefs} android={android} save={(patch) => save((d) => ({ ...d, prefs: { ...d.prefs, ...patch } }))} />

        <Group title="Import rides">
          <Row label="Files" note={last("Files") ?? "FIT, TCX, CSV or ZIP"} disabled={busy} onClick={() => files.current.click()} />
          {(icu || health || groups.length > 0) && (
            <>
              <DateRow label="From" value={from} max={day} onChange={setFrom} />
              <DateRow label="To" value={day} max={dayKey()} onChange={setDay} />
            </>
          )}
          {icu && <Row label="Intervals.icu" note={last("Intervals.icu")} disabled={busy || wrongDates} onClick={() => run("Intervals.icu")} />}
          {health && <Row label="Health Connect" note={last("Health Connect")} disabled={busy || wrongDates} onClick={() => run("Health Connect")} />}
          {!android && partners.map((name) => <Partner key={name} name={name} note={last(name)} busy={busy || wrongDates} sync={run} />)}
          {busy && <Row label="Cancel import" onClick={() => job.current?.abort()} />}
          <input
            type="file"
            multiple
            hidden
            ref={files}
            aria-label="Ride files"
            accept={android ? undefined : ".fit,.tcx,.csv,.zip"}
            onChange={(e) => {
              const picked = [...e.target.files];
              e.target.value = "";
              if (picked.length) run("Files", picked);
            }}
          />
        </Group>
        <Status text={data.error || message} />

        {powers.length > 0 && (
          <Group title="Best power, 90 days">
            <dl className="best-power">
              {powers.map(([seconds, watts]) => (
                <div key={seconds}>
                  <dt>{effort(+seconds)}</dt>
                  <dd>{watts} W</dd>
                </div>
              ))}
            </dl>
            <Row
              label="Recalculate"
              disabled={busy}
              onClick={() =>
                save((d) => ({
                  ...d,
                  rides: Object.fromEntries(
                    Object.entries(d.rides).map(([id, r]) => [
                      id,
                      analyze(r.estimatedFtp ? { ...r, tss: null, intensity: null } : r, ftp),
                    ]),
                  ),
                }))
              }
            />
          </Group>
        )}

        {groups.length > 0 && (
          <Group title={"Rides from other apps · " + groups.length}>
            {doubtful.length > 0 && (
              <Switch
                label="Only possible copies"
                checked={review}
                onChange={(on) => {
                  setReview(on);
                  setPage(0);
                }}
              />
            )}
            {list.slice(page * PAGE, page * PAGE + PAGE).map((g) => (
              <Ride
                key={g.items[0].id}
                group={g}
                twin={g.review && groups.find((h) => h.items[0].id === g.review)?.items[0]}
                rules={data.rules}
                saved={data.rides}
                recorded={(a) => logs.some((l) => sameRide(l, a))}
                rule={rule}
                save={save}
              />
            ))}
            {pages > 1 && (
              <Row label={`Page ${page + 1} of ${pages}`}>
                <button type="button" className="menu-action" disabled={!page} onClick={() => setPage(page - 1)}>
                  Back
                </button>
                <button type="button" className="menu-action" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
                  Next
                </button>
              </Row>
            )}
            <Row label="All of these dates" note={range}>
              <button type="button" className="menu-action" disabled={busy || wrongDates} onClick={() => exclude(true)}>
                Leave out
              </button>
              <button type="button" className="menu-action" disabled={busy || wrongDates} onClick={() => exclude(false)}>
                Use
              </button>
            </Row>
          </Group>
        )}

        <Group title="Backup">
          <Row label="Save to a file" onClick={backup} />
          <Row label="Restore from a file" disabled={busy} onClick={() => backups.current.click()} />
          {data.previous && <Row label="Undo restore" onClick={() => save((d) => d.previous)} />}
          {Object.values(data.rules).some((r) => r.deleted) && (
            <Row
              label="Allow deleted imports again"
              onClick={() =>
                save((d) => ({ ...d, rules: Object.fromEntries(Object.entries(d.rules).filter(([, r]) => !r.deleted)) }))
              }
            />
          )}
          <Row
            label="Delete imported rides"
            tone="danger"
            disabled={busy}
            onClick={async () =>
              (await ask("Delete all imported rides?\n\nRides recorded in Aero stay.", "Delete")) &&
              save((d) => ({ ...emptyData(), prefs: d.prefs }))
            }
          />
          <input
            type="file"
            hidden
            ref={backups}
            aria-label="Backup file"
            accept=".json"
            disabled={busy}
            onChange={(e) => {
              restore(e.target.files[0]);
              e.target.value = "";
            }}
          />
        </Group>
      </div>
    </Frame>
  );
}
