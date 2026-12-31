// The switch of the space game, in the ride settings. It's off until the rider turns it
// on, and then Aero has the ship. Off, nothing of the game runs or shows, and what the ship
// has so far stays. The look of Aero is the same either way.
import React from "react";
import { Switch } from "../Menu.jsx";
import { useSaved } from "../saved.mjs";

const isOn = (profile) => profile?.useSpace === true;
export const useSpaceOn = () => isOn(useSaved("profile")[0]);

export function SpaceSwitch({ profile, setProfile }) {
  return (
    <Switch
      label="Space game"
      checked={isOn(profile)}
      onChange={(useSpace) => setProfile((prev) => ({ ...prev, useSpace }))}
    />
  );
}
