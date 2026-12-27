import React, { useEffect, useRef, useState } from "react";
import { change } from "./riderStore.mjs";
import { emptyData, validate, analyze } from "./riderData.mjs";
import { importFiles } from "./historyImport.mjs";
import { api } from "./services.mjs";
import { dayKey } from "./training.mjs";
import { partners, pull } from "./sources.mjs";
import { styles } from "./variety.mjs";
import { sameRide } from "./outside.mjs";
import "./history.css";

function Partner({ name, busy, sync }) {
  const [s, set] = useState({}),
    [problem, fail] = useState("");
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
    if (s.pending) {
      const t = setTimeout(() => check(), 1800);
      return () => clearTimeout(t);
    }
  }, [s]);
  return (
    <p>
      <strong>{name}</strong>{" "}
      {problem ||
        (!s.configured
          ? "Partner credentials required"
          : s.pending
            ? "Waiting for authorization"
            : s.connected
              ? "Connected for this session"
              : "Disconnected")}
      {s.configured && (
        <button disabled={busy} onClick={() => check(s.connected || s.pending ? "disconnect" : "connect")}>
          {s.connected || s.pending ? "Disconnect" : "Connect"}
        </button>
      )}
      {s.connected && (
        <button disabled={busy} onClick={() => sync(name)}>
          Read workouts
        </button>
      )}
    </p>
  );
}

export default function HistoryPanel({ data, groups, ability, logs, close, ftp, icu, android }) {
  const dialog = useRef(),
    job = useRef();
  const [msg, status] = useState(""),
    [busy, setBusy] = useState(false),
    [from, start] = useState(dayKey(-89)),
    [day, end] = useState(dayKey()),
    [page, set] = useState(0),
    [review, filter] = useState(false),
    [category, choose] = useState("threshold"),
    [pick, select] = useState("");
  useEffect(() => {
    dialog.current.showModal();
    return () => job.current?.abort();
  }, []);
  const list = groups.filter((g) => !review || g.review || g.items.length > 1).reverse();
  const prefs = data.prefs;
  const save = (fn) => change(fn).catch((e) => status(e.message));
  const preferences = (patch) => save((d) => ({ ...d, prefs: { ...d.prefs, ...patch } }));
  const rule = (id, patch) => save((d) => ({ ...d, rules: { ...d.rules, [id]: { ...d.rules[id], ...patch } } }));
  async function run(source, files) {
    if (job.current) return;
    const controller = (job.current = new AbortController());
    setBusy(true);
    status("Reading…");
    try {
      const result = files
        ? await importFiles(files, ftp, controller.signal, status)
        : await pull(source, from, day, ftp, icu, controller.signal, status);
      controller.signal.throwIfAborted();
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
      status(
        result.rides.length +
          " rides read · " +
          result.errors.length +
          " issues. " +
          result.errors.slice(0, 4).join(" · "),
      );
      set(0);
    } catch (e) {
      status(controller.signal.aborted ? "Cancelled. No changes saved." : e.message);
    } finally {
      setBusy(false);
      job.current = null;
    }
  }
  async function backup() {
    if (android) {
      try {
        const name = "Aero-history-" + dayKey() + ".json";
        await window.aero.exportFile(name, JSON.stringify({ ...data, previous: undefined }));
        await window.aero.saveFile(name);
      } catch (e) {
        status(e.message);
      }
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify({ ...data, previous: undefined })], { type: "application/json" }),
    );
    link.download = "Aero-history-" + dayKey() + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  async function restore(file) {
    if (!file) return;
    try {
      const d = validate(JSON.parse(await file.text()));
      if (
        !window.confirm("Replace imported history and preferences on this device? Current history is saved for undo.")
      )
        return;
      await change((old) => ({ ...d, previous: { ...old, previous: undefined } }));
      status("Restored rider data.");
    } catch (e) {
      status(e.message);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="history-panel"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2>Rider data</h2>
        <button disabled={busy} onClick={close}>
          Done
        </button>
      </header>
      <p>Local to this rider and device. Imports are read-only. Original Aero recordings stay separate.</p>
      <section>
        <h3>Workout preferences</h3>
        <label>
          Variety{" "}
          <select value={prefs.mode} onChange={(e) => preferences({ mode: e.target.value })}>
            {["Familiar", "Balanced", "Adventurous"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <button onClick={() => preferences(emptyData().prefs)}>Reset learning</button>
        <p>
          <select aria-label="Training category" value={category} onChange={(e) => choose(e.target.value)}>
            {["endurance", "tempo", "sweet", "threshold", "vo2", "anaerobic", "sprint"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>{" "}
          <select aria-label="Preferred style" value={pick} onChange={(e) => select(e.target.value)}>
            <option value="">Choose a style</option>
            {styles.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          {pick &&
            ["Less", "Neutral", "More"].map((label, i) => (
              <button
                key={i}
                onClick={() => preferences({ scores: { ...prefs.scores, [category + "/" + pick]: (i - 1) * 5 } })}
              >
                {label}
              </button>
            ))}
        </p>
        {Object.entries(prefs.scores)
          .filter(([k, v]) => k.startsWith(category + "/") && Math.abs(v) > 0.1)
          .map(([k, v]) => (
            <span key={k}>
              {k.split("/")[1]} {v > 0 ? "↑" : "↓"}　
            </span>
          ))}
      </section>
      <section>
        <h3>Import cycling history</h3>
        <label>
          FIT, TCX, CSV or ZIP{" "}
          <input
            type="file"
            multiple
            disabled={busy}
            accept=".fit,.tcx,.csv,.zip"
            onChange={(e) => {
              const files = [...e.target.files];
              e.target.value = "";
              if (files.length) run("Files", files);
            }}
          />
        </label>
        <p>
          CSV columns: start (ISO timestamp), seconds, name, meters, avgWatts, tss. Missing stress is estimated only for
          complete power recordings using your current FTP.
        </p>
        <label>
          From <input type="date" value={from} onChange={(e) => start(e.target.value)} />
        </label>{" "}
        <label>
          Through <input type="date" max={dayKey()} value={day} onChange={(e) => end(e.target.value)} />
        </label>
        <p>
          <button disabled={!icu || busy} onClick={() => run("Intervals.icu")}>
            Read Intervals.icu rides and streams
          </button>
          {android && (
            <button disabled={busy} onClick={() => run("Health Connect")}>
              Read Health Connect rides and recovery
            </button>
          )}
        </p>
        {!android && partners.map((name) => <Partner key={name} name={name} busy={busy} sync={run} />)}
        {Object.entries(data.sync).map(([key, s]) => (
          <p key={key}>
            {key} · {new Date(s.at).toLocaleString()} · {s.issues} issues{" "}
            {key !== "Files" && (
              <button disabled={busy} onClick={() => start(s.day)}>
                Continue from {s.day}
              </button>
            )}
          </p>
        ))}
        <strong role="status">{data.error || msg}</strong>
        {busy && <button onClick={() => job.current?.abort()}>Cancel import</button>}
      </section>
      <section>
        <h3>Recent power · 90 days</h3>
        <p>
          {ability.confidence} · {ability.count} recordings · {data.wellness.length} wellness samples
        </p>
        {Object.entries(ability.curve).map(([s, w]) => (
          <span key={s}>
            {+s >= 60 ? s / 60 + "m" : s + "s"} · {w} W　
          </span>
        ))}
        <p>
          <button
            disabled={busy}
            onClick={() =>
              save((d) => ({
                ...d,
                rides: Object.fromEntries(
                  Object.entries(d.rides).map(([k, r]) => [
                    k,
                    analyze(r.estimatedFtp ? { ...r, tss: null, intensity: null } : r, ftp),
                  ]),
                ),
              }))
            }
          >
            Rebuild power curves
          </button>
        </p>
      </section>
      <section>
        <h3>External records · {groups.length} groups</h3>
        <p>
          {groups.reduce((s, g) => s + g.items.length - 1, 0)} duplicate copies ·{" "}
          {groups.filter((g) => g.review).length} possible matches
        </p>
        <p>Apply the date range above to external records. Exclusions can be reversed.</p>
        {["Exclude range", "Restore range"].map((title, i) => (
          <button
            key={title}
            disabled={busy || !from || !day || day < from}
            onClick={() => {
              if (confirm(title + " · " + from + " through " + day + "?"))
                save((d) => {
                  const rules = { ...d.rules };
                  for (const a of groups.flatMap((g) => g.items))
                    if (a.day >= from && a.day <= day) rules[a.id] = { ...rules[a.id], exclude: !i };
                  return { ...d, rules };
                });
            }}
          >
            {title}
          </button>
        ))}
        <label>
          <input
            type="checkbox"
            checked={review}
            onChange={(e) => {
              filter(e.target.checked);
              set(0);
            }}
          />{" "}
          Show only duplicates and possible matches
        </label>
        {list.slice(page * 20, page * 20 + 20).map((g) => (
          <details key={g.items[0].id}>
            <summary>
              {g.items[0].day} · {g.best?.name || g.items[0].name} ·{" "}
              {g.best ? Math.round(g.best.seconds / 60) + " min" : "Excluded"}{" "}
              {g.items.length > 1 ? " · " + g.items.length + " sources" : ""} {g.review ? " · Review" : ""}
            </summary>
            {g.review && (
              <p>
                Possible match with {groups.find((h) => h.items[0].id === g.review)?.items[0].name}{" "}
                <button onClick={() => rule(g.items[0].id, { merge: g.review, split: false })}>Merge</button>
              </p>
            )}
            {g.items.map((a) => {
              const r = data.rules[a.id] || {};
              return (
                <div key={a.id}>
                  <b>
                    {a.source || "Intervals.icu"} {a.origin} {g.best?.id === a.id ? "· selected" : ""}
                  </b>{" "}
                  · {a.start} · {a.avgWatts ?? "—"} W · {a.tss ?? "—"} TSS {a.estimatedFtp ? "(estimated)" : ""} ·{" "}
                  {a.coverage == null ? "Summary" : Math.round(100 * a.coverage) + "% power coverage"}
                  {logs.some((l) => sameRide(l, a)) && <p>Also recorded in Aero. Local ride counts toward load.</p>}
                  <p>
                    <button onClick={() => rule(a.id, { exclude: !r.exclude })}>
                      {r.exclude ? "Restore" : "Exclude"}
                    </button>
                    <button onClick={() => rule(a.id, { load: !r.load })}>
                      {r.load ? "Include in load" : "Ignore for load"}
                    </button>
                    <button onClick={() => rule(a.id, { model: !r.model })}>
                      {r.model ? "Include in power curve" : "Ignore for power curve"}
                    </button>
                    {g.items.length > 1 &&
                      a.samples?.length > 0 &&
                      ["heart", "cadence"].map((k) => (
                        <button
                          key={k}
                          aria-pressed={g.best?.streams?.[k] === a.id}
                          onClick={() =>
                            save((d) => {
                              const rules = { ...d.rules };
                              for (const item of g.items) rules[item.id] = { ...rules[item.id], [k]: item.id === a.id };
                              return { ...d, rules };
                            })
                          }
                        >
                          {g.best?.streams?.[k] === a.id ? "✓ " : ""}Use {k === "heart" ? "heart rate" : k}
                        </button>
                      ))}
                    {g.items.length > 1 && (
                      <button
                        onClick={() =>
                          save((d) => {
                            const rules = { ...d.rules };
                            for (const item of g.items)
                              rules[item.id] = { ...rules[item.id], primary: item.id === a.id };
                            return { ...d, rules };
                          })
                        }
                      >
                        Prefer this record
                      </button>
                    )}
                    <button onClick={() => rule(a.id, { merge: null, split: !r.split })}>
                      {r.split ? "Auto match" : "Keep separate"}
                    </button>
                    {data.rides[a.id] && (
                      <button
                        onClick={() => {
                          if (confirm("Delete this local import? Future imports will skip this record."))
                            save((d) => {
                              const rides = { ...d.rides };
                              delete rides[a.id];
                              return { ...d, rides, rules: { ...d.rules, [a.id]: { deleted: true } } };
                            });
                        }}
                      >
                        Delete import
                      </button>
                    )}
                  </p>
                </div>
              );
            })}
          </details>
        ))}
        <button disabled={!page} onClick={() => set(page - 1)}>
          Previous
        </button>{" "}
        {page + 1}{" "}
        <button disabled={(page + 1) * 20 >= list.length} onClick={() => set(page + 1)}>
          Next
        </button>
      </section>
      <section>
        <h3>Local history backup</h3>
        <p>
          Includes personal metrics, preferences and import decisions. Store privately. Original Aero rides use their
          existing backup.
        </p>
        <button
          disabled={busy}
          onClick={() => {
            if (
              confirm(
                "Remove all imported activities and wellness samples, including the undo copy? Your Aero recordings will remain.",
              )
            )
              save((d) => ({ ...emptyData(), prefs: d.prefs }));
          }}
        >
          Clear imported history
        </button>
        <button onClick={backup}>Export JSON</button>
        <input
          type="file"
          aria-label="Restore JSON"
          accept=".json"
          disabled={busy}
          onChange={(e) => restore(e.target.files[0])}
        />
        {data.previous && <button onClick={() => save((d) => d.previous)}>Undo restore</button>}
        <button
          onClick={() =>
            save((d) => ({ ...d, rules: Object.fromEntries(Object.entries(d.rules).filter(([, r]) => !r.deleted)) }))
          }
        >
          Allow deleted files to import again
        </button>
      </section>
    </dialog>
  );
}
