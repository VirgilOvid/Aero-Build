// Who rides, if several people use Aero on this computer: their part of the settings.
// WhoRides.jsx asks at the start, and desktop/riders.ts has their folders.
import React, { useEffect, useState } from "react";
import { ask, leaveUnsaved } from "./Ask.jsx";
import { account } from "./account.mjs";
import { Row, Status } from "./Menu.jsx";

/** `now` is the id of who rides. The first rider has none. A new one is in the list after
 * the first start. */
export function useRiders({ welcomed }) {
  const [riders, setRiders] = useState({ now: "", list: [] });
  useEffect(() => {
    window.aero?.riders?.().then(setRiders, () => {});
  }, [welcomed]);
  return riders;
}
/** Asks who rides. The page loads again for that. */
export const switchRider = async () => {
  if (await leaveUnsaved()) await window.aero.switchRider();
};

export function RiderSettings({ riders: { now, list }, profile }) {
  const [problem, setProblem] = useState("");
  const go = (work) => () =>
    work().catch((error) => setProblem(error.message.replace(/^Error invoking.*?: (Error: )?/, "")));
  async function remove() {
    if (account.info().on) await account.sync();
    const { on, problem } = account.info();
    const rest =
      on && !problem
        ? "The account keeps rides and plan."
        : (on ? "Not everything is in the account yet. " : "") + "Rides and plan are deleted. This can’t be undone.";
    if (!(await ask(`Remove ${profile.name}?\n\n${rest}`, "Remove"))) return;
    if (on) await account.signOut().catch(() => {});
    await window.aero.removeRider();
  }
  return (
    <>
      <div className="menu-rows">
        {list.map(({ id, name }) => (
          <Row key={id} label={id === now ? profile.name : name} value={id === now ? "Riding" : ""} />
        ))}
      </div>
      <div className="menu-rows">
        {list.length > 1 && <Row label="Switch rider" onClick={go(switchRider)} />}
        <Row label="Add rider" note="Own account, rides and plan" onClick={go(() => window.aero.addRider())} />
        {now && <Row label={"Remove " + profile.name} onClick={go(remove)} />}
      </div>
      <Status text={problem} />
    </>
  );
}
