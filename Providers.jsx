import { useState, useEffect, useRef } from "react";
import { account } from "./account.mjs";
import { past } from "./pastStore.mjs";
import { api } from "./services.mjs";

/** "Local" means that no provider is set up. */
const initial = { provider: "Local", providers: {}, intervals: "" };
export const coaches = {
  Gemini: "Google Gemini",
  OpenAI: "OpenAI",
  Anthropic: "Anthropic",
  Compatible: "Other server",
  Ollama: "Ollama",
};
const sign = (provider, s = {}) => JSON.stringify([provider, s.model, s.key, s.endpoint]);
/** A light model is enough to read a sentence, and it answers fast. */
const light = /(^|[^a-z])(haiku|mini|nano|flash|small|lite)([^a-z]|$)/i;
const filled = (s, ...names) => names.every((name) => s[name]?.trim());
export function useProviders(notify) {
  const [data, update] = useState(initial);
  const [saved, setSaved] = useState(null);
  const [restored, setRestored] = useState(false);
  const edited = useRef(false);
  /** The last test, or the last list of models, and the settings it belongs to. */
  const [outcome, setOutcome] = useState({});
  const [listed, setListed] = useState({});
  const [testing, setTesting] = useState(false);
  const probe = useRef(null);
  /** The key for Intervals.icu that is in use, or undefined until the vault is open. */
  const intervals = useRef(undefined);
  /** The same if it came from the rider's account, where another device connected it. */
  const [shared, setShared] = useState("");
  const latest = useRef({});
  latest.current = { data, saved };
  useEffect(
    () =>
      account.keepLogin({
        read: () => (latest.current.data.intervals.trim() === intervals.current ? intervals.current : undefined),
        async write(key) {
          const { data, saved } = latest.current;
          const next = { ...(saved ?? initial), intervals: key };
          intervals.current = key;
          if (!key) void past.clear();
          // Another key can be half typed.
          update(data === saved || data === initial ? next : (old) => ({ ...old, intervals: key }));
          setShared(key);
          if (await window.aero.save(next)) setSaved(next);
        },
      }),
    [],
  );
  function set(next) {
    edited.current = true;
    if (sign(next.provider, next.providers[next.provider]) !== sign(provider, settings)) {
      probe.current?.abort();
      probe.current = null;
      setTesting(false);
    }
    update(next);
  }
  useEffect(() => {
    window.aero
      ?.secrets()
      .then((d) => {
        intervals.current ??= (d.intervals ?? "").trim();
        account.loginKnown();
        if (d.providers && !edited.current) {
          update(d);
          setSaved(d);
          setRestored(true);
        }
      })
      .catch(() => notify("Could not open the saved keys"));
  }, [notify]);
  const provider = data.provider;
  const settings = data.providers[provider] || {};
  const ready = {
    Local: false,
    Gemini: filled(settings, "key"),
    Ollama: filled(settings, "model"),
    Compatible: filled(settings, "endpoint", "model"),
  }[provider] ?? filled(settings, "key", "model");
  /** The key and server, whatever the model. */
  const door = sign(provider, { ...settings, model: "" });
  const tested = outcome.of === sign(provider, settings) ? outcome : {};
  useEffect(
    () => () => {
      probe.current?.abort();
      probe.current = null;
    },
    [],
  );
  function patch(value) {
    set({
      ...data,
      providers: { ...data.providers, [provider]: { ...settings, ...value } },
    });
  }
  async function ask(note, signal, using = settings) {
    if (provider === "Local") return {};
    if (!["Ollama", "Compatible"].includes(provider) && !settings.key?.trim())
      throw Error("Enter the " + provider + " API key");
    return await api("coach", { provider, ...using, note }, signal);
  }
  /** Without a model it finds one first. Gemini picks its own for every key. */
  async function findModel(signal) {
    const { models } = await api("coach", { provider, ...settings, list: true }, signal);
    if (signal.aborted) return settings;
    const using = { ...settings, model: models.find((name) => light.test(name)) ?? models[0] };
    setListed({ of: door, names: models });
    edited.current = true;
    update((old) => ({ ...old, providers: { ...old.providers, [provider]: using } }));
    return using;
  }
  async function test() {
    probe.current?.abort();
    const req = new AbortController();
    probe.current = req;
    const start = performance.now();
    setTesting(true);
    setOutcome({});
    let using = settings;
    const finish = (text, model) => {
      if (req === probe.current) setOutcome({ of: sign(provider, using), door, text, model });
    };
    try {
      if (provider !== "Gemini" && !settings.model?.trim()) using = await findModel(req.signal);
      if (req !== probe.current) return;
      const info = await ask(
        "45 min endurance",
        req.signal,
        using,
      );
      finish(
        "Connected • " +
          info.model +
          " • " +
          (info.minutes || "—") +
          " min • " +
          Math.round(performance.now() - start) +
          " ms",
        info.model,
      );
    } catch (e) {
      finish(e.message.replace(/^Coach • /, ""));
    } finally {
      if (req === probe.current) {
        probe.current = null;
        setTesting(false);
      }
    }
  }
  /** Save the keys. `next` also changes the settings. */
  async function keep(next = data) {
    if (next === saved || next === initial) return;
    if (next !== data) set(next);
    const key = next.intervals.trim();
    const changed = key !== (intervals.current ?? "");
    intervals.current = key;
    if (changed) {
      setShared("");
      account.loginChanged(!key);
      void (key ? past.again() : past.clear());
    }
    try {
      if (await window.aero.save(next)) setSaved(next);
      else if (next.intervals || Object.values(next.providers).some((s) => s.key))
        notify("Aero forgets the keys when it closes");
    } catch {
      notify("Could not save the keys");
    }
  }
  return {
    data,
    keep,
    restored,
    saved: data === saved,
    shared,
    set,
    provider,
    settings,
    patch,
    ready,
    door,
    models: listed.of === door ? listed.names : [],
    result: tested.text || "",
    /** This key and server answered a test. The rider may choose another model. */
    works: outcome.door === door && !!outcome.model,
    test,
    testing,
    ask,
  };
}
