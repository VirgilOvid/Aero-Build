// During a ride: what the rider earns right now, and how much of it so far.
import React, { useRef } from "react";
import { Art, count } from "./Art.jsx";
import { useSpaceOn } from "./on.jsx";
import { rideMeter } from "./rules.mjs";
import "./space.css";

export const Earning = (props) => useSpaceOn() && <Meter {...props} />;

function Meter({ samples, ftp, workout }) {
  const meter = useRef(null);
  meter.current ??= { ...rideMeter(ftp, workout), read: 0, now: "fuel" };
  const m = meter.current;
  // `samples` grows by one row per second, and starts full in a ride that goes on.
  for (; m.read < samples.length; m.read++) m.now = m.add(samples[m.read][1]) ?? m.now;
  return (
    <span className="sp-earning" role="img" aria-label={`${count(m.work[m.now])} ${m.now}`}>
      <Art name={m.now} />
      <span className="sp-num">+{Math.floor(m.work[m.now])}</span>
    </span>
  );
}
