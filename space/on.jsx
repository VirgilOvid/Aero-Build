// The switch of the space game, in the ride settings. It's off until the rider turns it
// on, and then Aero has the ship and its black, blue and red look. Off, nothing of the
// game runs or shows, and what the ship has so far stays.
import React, { useLayoutEffect } from "react";
import { Switch } from "../Menu.jsx";
import { useSaved } from "../saved.mjs";
import { paint } from "./colors.js";

const isOn = (profile) => profile?.useSpace === true;
export const useSpaceOn = () => isOn(useSaved("profile")[0]);

/** App.jsx uses it once, for all screens. look.css and desk.css wait for the attribute. */
export function useLook() {
  const on = useSpaceOn();
  paint(on);
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute("data-space", on);
  }, [on]);
  return on;
}

export function SpaceSwitch({ profile, setProfile }) {
  return (
    <Switch
      label="Space game"
      note="Rides build and fly a ship"
      checked={isOn(profile)}
      onChange={(useSpace) => setProfile((prev) => ({ ...prev, useSpace }))}
    />
  );
}
