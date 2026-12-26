// The ride as a small window over all others, so that a film in any app has the screen.
// The page opens it and draws in it (MiniRide.jsx). Aero's own window hides meanwhile.
import { screen } from "electron";
import type { Rectangle } from "electron";

export const MINI = "aero-mini";
export const LEAST = { width: 440, height: 96 };

const inside = (a: Rectangle, b: Rectangle) =>
  a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1;

/** Where it was last, or at the bottom of `area`, in the middle. */
export function miniBounds(last: unknown, area: Rectangle): Rectangle {
  const saved = last as Rectangle | undefined;
  const known = saved && [saved.x, saved.y, saved.width, saved.height].every(Number.isSafeInteger);
  if (known && saved.width >= LEAST.width && saved.height >= LEAST.height)
    if (screen.getAllDisplays().some((d) => inside(saved, d.workArea)))
      return { x: saved.x, y: saved.y, width: saved.width, height: saved.height };
  const width = Math.round(Math.min(area.width, Math.max(640, Math.min(1200, area.width * 0.52))));
  const height = Math.round(width * 0.15);
  return { x: area.x + Math.round((area.width - width) / 2), y: area.y + area.height - height, width, height };
}

/** The larger part of the screen, above or below the small window, for Plex. */
export function besides(mini: Rectangle, area: Rectangle): Rectangle {
  const above = mini.y - area.y;
  const below = area.y + area.height - mini.y - mini.height;
  const height = Math.max(above, below);
  // In the middle of the screen, it lies over Plex.
  if (height < area.height * 0.6 || height > area.height) return area;
  return { x: area.x, y: above >= below ? area.y : area.y + area.height - height, width: area.width, height };
}
