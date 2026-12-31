// Controller buttons for the screens, as desktop/main.ts routes them: buttons
// move through menus, and on the ride screen they run the rider's own layout.
import { Pads, loadControls, padEvent, type Controls } from "../shared/controls.ts";

const KEY = "aero:controls";

type Event = Record<string, unknown>;

function saved(storage: Storage) {
  try {
    return JSON.parse(storage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

export function createPads(storage: Storage, visible: () => boolean) {
  const listeners = new Set<(event: Event) => void>();
  const send = (event: Event) => listeners.forEach((fn) => fn(event));
  // Read each time, because restoring a backup changes them too.
  const controls = () => loadControls(saved(storage));
  let riding = false;
  let quick = false;
  // There is no second screen to switch to, so no button waits for a chord.
  const pads = new Pads((key) => {
    send({ type: "button", key });
    const event = padEvent(key, controls(), "workout", riding, quick);
    if (event.type === "navigate") {
      if (visible()) send(event);
    } else if (event.action && event.action !== "switch") {
      // Behind another app a controller can stop the trainer, but never start it.
      const { action } = event;
      send({ type: "ride", action: action === "playPause" && !visible() ? "pause" : action });
    }
  }, [], (key, again) => {
    const event = padEvent(key, controls(), "workout", riding, quick);
    if (event.type === "navigate" && visible()) send({ ...event, again });
  });

  return {
    update: pads.update.bind(pads),
    listen(fn: (event: any) => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    ride(active: boolean, settings: boolean) {
      riding = active;
      quick = settings;
    },
    riding: () => riding,
    controls,
    configure(next: Partial<Controls>) {
      storage.setItem(KEY, JSON.stringify({ workoutMap: loadControls(next).workoutMap }));
    },
    send,
  };
}

export type PadRouter = ReturnType<typeof createPads>;
