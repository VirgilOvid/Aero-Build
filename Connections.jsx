// The steps to connect Intervals.icu, COROS and the AI coach: in the setup on first
// start, and in the sheets of the Android app's Settings.
import React from "react";
import { ExternalLink } from "lucide-react";
import { useAccount } from "./account.mjs";
import { Choice, Row, Switch, TextField } from "./Menu.jsx";
import { usePast } from "./pastStore.mjs";
import { faults } from "./faults.mjs";
import { coaches } from "./Providers";
import { keyPages } from "./shared/keys.ts";
import { useFaults } from "./useFaults.js";

export function KeyPage({ name, label, note }) {
  return (
    <Row label={label} note={note} onClick={() => window.aero.openKeyPage(name).catch(() => {})}>
      <ExternalLink size={18} className="menu-more" />
    </Row>
  );
}

/** For this device. Off until the rider says yes. */
export function FaultSwitch() {
  const { may } = useFaults();
  return <Switch label="Send error reports" note="Where Aero failed. No name, no workouts" checked={may === true} onChange={faults.allow} />;
}

/** In the settings, under About. */
export const LegalRows = () => (
  <>
    <KeyPage name="Privacy" label="Privacy policy" />
    <KeyPage name="Terms" label="Terms" note="Aero isn’t a medical device" />
  </>
);

/** How much of the rider's history is here. */
export function PastRow() {
  const { list, loading } = usePast();
  const first = list.reduce((day, a) => (a.day < day ? a.day : day), "9").slice(0, 4);
  if (!list.length && !loading) return null;
  return <Row label="Activities" value={loading ? `Loading ${loading}…` : `${list.length.toLocaleString()} since ${first}`} />;
}
/** The plan in the calendar there (useIcuPlan.js) */
export function PlanSwitch({ label = "Send plan", out }) {
  const note = out.problem
    ? "Not sent: " + out.problem
    : out.without.length
      ? `No pace on a watch until Intervals.icu has a threshold pace for ${out.without.map((sport) => sport + "s").join(" and ")}`
      : "To its calendar, and on to a watch";
  return <Switch label={label} note={note} checked={out.on} onChange={out.turn} />;
}
/** Below "Disconnect" */
export const without = (own) => "Also removes its activities" + (own.on ? ", on every device" : "");

/** The connection to COROS (useCoros.js) */
export function CorosFields({ coros }) {
  const own = useAccount();
  const { progress, problem, at } = coros;
  if (coros.joining) return <Row label="Waiting for the browser…" value="Cancel" onClick={coros.cancel} />;
  if (!coros.signed) return <Row label="Connect" note="Workouts from the watch" disabled={!coros.on} onClick={coros.signIn} />;
  return (
    <>
      <Row
        label={progress?.of ? `Importing ${progress.done} of ${progress.of}…` : coros.busy ? "Importing…" : "Import now"}
        note={problem || (at > 0 && "Last: " + new Date(at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }))}
        disabled={coros.busy}
        onClick={coros.importNow}
      />
      <Row label="Disconnect" note={without(own)} tone="danger" disabled={coros.busy} onClick={coros.disconnect} />
    </>
  );
}

export function IntervalsFields({ p }) {
  const { icu } = p;
  if (icu.joining) return <Row label="Waiting for the browser…" value="Cancel" onClick={icu.cancel} />;
  if (icu.signed) return <Row label="Account" value="Connected" />;
  if (icu.on)
    return p.data.intervals ? (
      <Row label="Sign in" note="Replaces the API key" onClick={icu.signIn} />
    ) : (
      <Row label="Connect" note="Opens the browser" onClick={icu.signIn} />
    );
  return (
    <>
      <KeyPage name="Intervals" label="Get the API key" note="Under Developer settings" />
      <TextField
        label="API key"
        type="password"
        value={p.data.intervals}
        onChange={(intervals) => p.set({ ...p.data, intervals })}
      />
    </>
  );
}

// The most common reason why a new key doesn't work.
const credit = {
  OpenAI: "Needs API credit, not a ChatGPT plan",
  Anthropic: "Needs API credit, not a Claude plan",
};

/** `brief` leaves the model out until there is something to choose, or a server
 * that doesn't say which models it has. */
export function CoachFields({ p, brief }) {
  const { provider, data, patch, settings } = p;
  const chosen = provider !== "Local";
  const models = settings.model && !p.models.includes(settings.model) ? [settings.model, ...p.models] : p.models;
  return (
    <>
      <Choice
        label="Service"
        value={provider}
        options={[...(chosen ? [] : [["Local", "Choose"]]), ...Object.entries(coaches)]}
        onChange={(value) => p.set({ ...data, provider: value })}
      />
      {provider === "Compatible" && (
        <TextField
          label="Server"
          type="url"
          placeholder="https://server/v1"
          value={settings.endpoint}
          onChange={(endpoint) => patch({ endpoint, key: "" })}
        />
      )}
      {keyPages[provider] && (
        <KeyPage name={provider} label="Get a key" note={credit[provider] || new URL(keyPages[provider]).host} />
      )}
      {chosen && provider !== "Ollama" && (
        <TextField
          label="API key"
          type="password"
          placeholder={provider === "Compatible" ? "If needed" : "Paste"}
          value={settings.key}
          onChange={(key) => patch({ key })}
        />
      )}
      {p.models.length > 0 ? (
        <Choice
          label="Model"
          value={settings.model}
          options={models.map((name) => [name, name])}
          onChange={(model) => patch({ model })}
        />
      ) : (
        chosen &&
        (!brief || (p.result && !keyPages[provider])) && (
          <TextField label="Model" placeholder="Automatic" value={settings.model} onChange={(model) => patch({ model })} />
        )
      )}
    </>
  );
}

/** What the rider writes before a ride, and where it goes. */
export const coachPrivacy = ({ provider }) =>
  provider === "Local"
    ? ""
    : provider === "Ollama"
      ? "Notes stay on this device."
      : `Notes go to ${provider === "Compatible" ? "the server" : coaches[provider]}.`;
