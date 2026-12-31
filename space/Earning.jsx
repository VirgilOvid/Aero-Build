// During a ride: the fuel that it earned so far. Every minute earns the same.
import React, { useRef } from "react";
import { Art, count } from "./Art.jsx";
import { useSpaceOn } from "./on.jsx";
import { HOUR, rideMeter } from "./rules.mjs";
import "./space.css";

export const Earning = (props) => useSpaceOn() && <Meter {...props} />;

function Meter({ samples }) {
  const meter = useRef(null);
  meter.current ??= { ...rideMeter(), read: 0 };
  const m = meter.current;
  // `samples` grows by one row per second, and starts full in a ride that goes on.
  for (; m.read < samples.length; m.read++) m.add(samples[m.read]);
  const fuel = Math.floor((HOUR.fuel * m.seconds()) / 3600);
  return (
    <span className="sp-earning" role="img" aria-label={count(fuel) + " fuel"}>
      <Art name="fuel" />
      <span className="sp-num">+{fuel}</span>
    </span>
  );
}
