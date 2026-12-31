type Output = {
  id: number;
  label: string;
  internal: boolean;
  size?: { width: number; height: number };
  scaleFactor?: number;
};
type Preferences = {
  workout: string;
  media: string;
  workoutLabel?: string;
  mediaLabel?: string;
  workoutSize?: string;
  mediaSize?: string;
};

// X11 may omit both the connector name and the display label. A saved
// resolution is a fallback only for an unambiguous, unnamed screen.
function sizeOf(d: Output) {
  return !d.label && d.size
    ? `${d.size.width}x${d.size.height}@${d.scaleFactor ?? 1}`
    : "";
}
export function uniqueSize(all: Output[], output?: Output) {
  const size = output && sizeOf(output);
  return size && all.filter((d) => sizeOf(d) === size).length === 1 ? size : "";
}

// IDs can change when a Wayland output disappears. Keep the numeric IDs for
// older profiles and use a unique label to recover an explicit choice.
export function resolveDisplays<T extends Output>(
  all: T[],
  primary: T,
  config: Preferences,
) {
  function selected(id: string, label?: string, size?: string) {
    if (!id) return;
    const matching = label ? all.filter((d) => d.label === label) : all;
    const exact = matching.find((d) => String(d.id) === id);
    if (exact) return exact;
    if (label) return matching.length === 1 ? matching[0] : undefined;
    if (!size) return;
    const sameSize = all.filter((d) => sizeOf(d) === size);
    return sameSize.length === 1 ? sameSize[0] : undefined;
  }
  const video = selected(config.media, config.mediaLabel, config.mediaSize);
  const chosen = selected(
    config.workout,
    config.workoutLabel,
    config.workoutSize,
  );
  const candidates = all.filter((d) => d.id !== video?.id);
  const workout =
    chosen ??
    candidates.find(
      (d) => d.internal || /(?:^|\()(eDP|LVDS|DSI)-/i.test(d.label),
    ) ??
    candidates.find((d) => d.id === primary.id) ??
    candidates[0] ??
    primary;
  const media =
    (video && video.id !== workout.id ? video : undefined) ??
    all.find((d) => d.id !== workout.id) ??
    workout;
  return { workout, media, chosen, video };
}
