// Over the numbers while the ride doesn't run, so that nobody pedals for nothing.
import React from "react";

/** `waiting` is empty while the ride runs. */
export const RidePaused = ({ waiting }) =>
  waiting && (
    <div className="ride-paused" role="status">
      <b>{waiting.title}</b>
      {waiting.note && <span>{waiting.note}</span>}
    </div>
  );
