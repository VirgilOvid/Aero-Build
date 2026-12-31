// The game's own start: the ship, what rides pay, the week, and what is on board. It opens
// once, as soon as the game is on and nothing else is, and again from Stores.
import React, { useMemo, useRef, useState } from "react";
import { useBack } from "../back.mjs";
import { android } from "../platform.mjs";
import Setup, { Points } from "../Setup.jsx";
import { Art, ShipArt } from "./Art.jsx";
import { HOUR, PARTS, shipState } from "./rules.mjs";
import { useLook } from "./Paint.jsx";
import { POWER } from "./works.mjs";
import { ahead, Amount, Eta, useScale, Week } from "./Ship.jsx";

/** The ship in front of the stars. `ghost` shows it with these parts, on and off. */
export function Hero({ ship = "plane", built = 0, levels, ghost, ahead = "moon", children }) {
  const stage = useRef(null);
  const size = useScale(stage);
  const [look] = useLook();
  return (
    <div className="sp-hero" ref={stage}>
      <Art name={ahead} size={2} className="sp-ahead" />
      {!!size && (
        <div className="sp-hull">
          <ShipArt ship={ship} built={built} levels={levels} ghost={ghost} look={look} size={size} label="Ship" />
        </div>
      )}
      {children}
    </div>
  );
}
export const ALL_PARTS = (1 << PARTS.length) - 1;

const PAYS = [
  ["fuel", "Fuel", "Flies the ship", HOUR.fuel],
  ["alloy", "Alloy", "Builds and upgrades parts", HOUR.alloy],
  ["crystal", "Crystal", "Builds parts and colonies", HOUR.crystal],
  ["power", "Power", "Runs the outposts", 24 * POWER + " h"],
];

/** `onDone` hears whether to go to the ship. */
export default function Guide({ space, week, onDone }) {
  const [step, setStep] = useState(0);
  const { book, now } = space;
  const state = useMemo(() => shipState(book, now), [book, now]);
  const back = () => (step ? setStep(step - 1) : onDone(false));
  useBack(true, back);

  const ship = state.ships.findLast((ship) => ship.open);
  const flown = Object.keys(book).some((id) => id.startsWith("ride-"));
  const view = [
    {
      title: "The ship",
      body: (
        <div className="sp-beside">
          <Hero ghost={ALL_PARTS} />
          <p>Every ride, run and swim builds the ship and flies it to the stars.</p>
        </div>
      ),
    },
    {
      title: "An hour of training",
      body: (
        <>
          <ul className="sp-pays">
            {PAYS.map(([name, title, note, amount]) => (
              <li key={name}>
                <span>
                  <Art name={name} size={name === "power" ? 1.5 : 2} />
                </span>
                <div>
                  <h3>{title}</h3>
                  <p>{note}</p>
                </div>
                <b className="sp-num">+{amount}</b>
              </li>
            ))}
          </ul>
          <p>Easy or hard, planned or not</p>
        </>
      ),
    },
    {
      title: "Full weeks",
      body: (
        <>
          <Points items={["Finish the week’s workouts for a bonus", "Easy weeks count the same", "The ship flies on rest days too"]} />
          <Week week={week} />
        </>
      ),
    },
    {
      title: flown ? "On the way" : "Ready to launch",
      body: (
        <div className="sp-beside">
          <Hero ship={ship.id} built={ship.built} levels={ship.levels} ahead={ahead(state)}>
            <Eta state={state} />
          </Hero>
          <div className="sp-has">
            {["fuel", "alloy", "crystal"].map((name) => (
              <Amount key={name} name={name} value={state.has[name]} />
            ))}
          </div>
          <Points
            items={[
              flown ? "The latest workouts already count" : "The first workout launches the ship",
              android && "Devices moved to the top",
            ].filter(Boolean)}
          />
        </div>
      ),
      main: { label: "Go to ship", run: () => onDone(true) },
      other: { label: "Not now", run: () => onDone(false) },
    },
  ].map((page) => ({
    main: { label: "Continue", run: () => setStep(step + 1) },
    other: { label: "Skip", run: () => onDone(false) },
    ...page,
    body: <div className="space sp-guide">{page.body}</div>,
  }));
  return (
    <Setup
      name="Space game"
      head={`Step ${step + 1} of ${view.length}`}
      page={step}
      view={view[step]}
      onBack={step ? back : null}
      onClose={() => onDone(false)}
    />
  );
}
