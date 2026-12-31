// Ordinary gamepads, through the browser. The desktop polls them in inputs.py.
import { stickDirections, type Controllers } from "./inputs.ts";

/** The browser's standard layout. Triggers and stick clicks do nothing in Aero. */
const KEYS = "a b x y lb rb - - back menu - - up down left right".split(" ");

function held({ buttons, axes }: Gamepad) {
  const keys = KEYS.filter((key, i) => key !== "-" && buttons[i]?.pressed);
  const [x, y] = [axes[0] ?? 0, axes[1] ?? 0].map((v) => Math.round(v * 32767));
  return [...keys, ...stickDirections(x, y)];
}

export function watchGamepads(controllers: Controllers, visible: () => boolean) {
  let timer: ReturnType<typeof setInterval> | undefined;
  const poll = () => {
    for (const pad of navigator.getGamepads())
      if (pad)
        controllers.update(
          `pad${pad.index}`,
          pad.id.replace(/\s*\(.*/, "") || "Gamepad",
          visible() ? held(pad) : [],
        );
  };
  window.addEventListener("gamepadconnected", () => {
    timer ??= setInterval(poll, 20);
  });
  window.addEventListener("gamepaddisconnected", ({ gamepad }) => {
    controllers.update(`pad${gamepad.index}`, null, []);
    if (navigator.getGamepads().some(Boolean)) return;
    clearInterval(timer);
    timer = undefined;
  });
}
