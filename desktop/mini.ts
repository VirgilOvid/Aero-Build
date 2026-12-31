import type { Rectangle } from "electron";

export const MINI = "aero-mini";
export const LEAST = { width: 340, height: 96 };

export function opacityPercent(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(40, Math.min(100, Math.round(value))) : 95;
}

function usable(b: Rectangle, area: Rectangle) {
  // Old pointer-driven moves could grow the window to the whole work area.
  // Full-width strips and full-height side panels are both intentional.
  if (b.width >= area.width * 0.95 && b.height >= area.height * 0.95) return false;
  return b.x >= area.x - 1 && b.y >= area.y - 1 &&
    b.x + b.width <= area.x + area.width + 1 && b.y + b.height <= area.y + area.height + 1;
}

/** Coordinates from Electron are device-independent. Only ever set them at creation. */
export function miniBounds(last: unknown, area: Rectangle, workAreas: Rectangle[] = [area]): Rectangle {
  const saved = last as Rectangle | undefined;
  if (saved && [saved.x, saved.y, saved.width, saved.height].every(Number.isSafeInteger) &&
      saved.width >= LEAST.width && saved.height >= LEAST.height &&
      workAreas.some((a) => usable(saved, a))) {
    const { x, y, width, height } = saved;
    return { x, y, width, height };
  }
  const width = Math.max(LEAST.width, Math.round(area.width * 0.96));
  const height = Math.min(area.height, width >= 940 ? Math.max(104, Math.min(148, Math.round(width / 13))) : 188);
  const x = area.x + Math.round((area.width - width) / 2);
  const y = area.y + Math.max(0, area.height - height - 18);
  return { x, y, width, height };
}
