// Above the workout during a ride: the rider's own ship at the time of the ride, and the
// places that it passes. flight.mjs says which ones.
import React, { useEffect, useMemo, useRef } from "react";
import { useSaved } from "../saved.mjs";
import { Art, artSize, drawShip, SHIP_SIZE } from "./Art.jsx";
import { flight, NEAR } from "./flight.mjs";
import { useSpaceOn } from "./on.jsx";
import { useLook } from "./Paint.jsx";
import { shipState } from "./rules.mjs";
import "./space.css";

export const Flight = (props) => useSpaceOn() && <Way {...props} />;

function Way({ seconds, elapsed, moving }) {
  const [book] = useSaved("space");
  const places = useMemo(() => flight(book, seconds), [book, seconds]);
  const part = (at) => ({ left: Math.min(1, at / seconds) * 100 + "%" });
  return (
    <div className="sp-flight" aria-hidden="true">
      <i style={{ width: part(elapsed).left }} />
      {places.map(({ id, at, weeks }) => {
        const art = weeks ? "star-" + id : id;
        const [wide, high] = artSize(art);
        const near = Math.abs(elapsed - at) < NEAR;
        return (
          <span key={at} className={near ? "sp-near" : at > elapsed ? "sp-dim" : ""} style={part(at)}>
            <Art name={art} style={{ "--wide": Math.sqrt(wide * high) }} />
          </span>
        );
      })}
      <Hull book={book} moving={moving} style={{ "--part": part(elapsed).left }} />
    </div>
  );
}

// The small chart has its own time scale. Reuse the rider's ship without the map.
export function MiniShip({ moving }) {
  const [book] = useSaved("space");
  return <Hull book={book} moving={moving} />;
}

function Hull({ book, moving, style }) {
  const [look] = useLook();
  const canvas = useRef(null);
  const ship = useMemo(() => {
    const { ships } = shipState(book);
    return ships.findLast((one) => one.count) ?? ships[0];
  }, [book]);
  useEffect(() => {
    let wanted = true;
    const picture = Object.assign(document.createElement("canvas"), { width: SHIP_SIZE[0], height: SHIP_SIZE[1] });
    drawShip(picture.getContext("2d"), ship, look, 0, 0, 1).then(() => {
      if (!wanted) return;
      const brush = canvas.current.getContext("2d");
      brush.clearRect(0, 0, ...SHIP_SIZE);
      brush.drawImage(picture, 0, 0);
    });
    return () => (wanted = false);
  }, [ship, look]);
  return (
    <span className={"sp-flyer" + (moving ? " sp-moving" : "")} style={style}>
      <canvas ref={canvas} width={SHIP_SIZE[0]} height={SHIP_SIZE[1]} />
    </span>
  );
}
