export const controlLabel = (mediaFocus: boolean) =>
  mediaFocus ? "Plex Control" : "Workout Control";

export const defaults: Record<string, string> = {
  a: "playPause",
  b: "back",
  x: "left",
  y: "reset",
  up: "up",
  down: "down",
  left: "previous",
  right: "right",
  lb: "less",
  rb: "more",
  menu: "pause",
  back: "settings",
};
export const mediaDefaults: Record<string, string> = {
  a: "playPause",
  b: "back",
  x: "subs",
  y: "mute",
  up: "up",
  down: "down",
  left: "left",
  right: "right",
  lb: "previous",
  rb: "next",
  menu: "pause",
  back: "settings",
};
export type ButtonPacket = {
  id: string;
  buttons: string[];
  name: string | null;
};
const directions = ["up", "down", "left", "right"];
export class Pads {
  sources = new Map<string, string[]>();
  held = new Set<string>();
  pending = new Set<string>();
  emit: (key: string) => void;
  combo: string[];
  /** For menus: hears a direction again while it is held, and how often it has. */
  repeat?: (key: string, count: number) => void;
  timer?: ReturnType<typeof setTimeout>;
  constructor(emit: (key: string) => void, combo = ["lb", "rb"], repeat?: (key: string, count: number) => void) {
    this.emit = emit;
    this.combo = combo;
    this.repeat = repeat;
  }
  hold(key: string) {
    let count = 0;
    const next = () => {
      // A controller that fell silent doesn't go on for ever.
      if (!this.held.has(key) || ++count > 300) return;
      this.repeat?.(key, count);
      this.timer = setTimeout(next, 100);
    };
    this.timer = setTimeout(next, 450);
  }
  update({ id, buttons, name }: ButtonPacket) {
    if (!name) this.sources.delete(id);
    else this.sources.set(id, buttons);
    const next = new Set([...this.sources.values()].flat());
    const was = this.held;
    this.held = next;
    const pressed = [...next].filter((key) => !was.has(key));
    if (pressed.length || !next.size) clearTimeout(this.timer);
    if (!name) {
      this.clear();
      return;
    }
    const chord = this.combo.every((k) => next.has(k));
    if (chord && !this.combo.every((k) => was.has(k))) {
      this.clear();
      this.emit("switch");
    }
    for (const key of next) {
      if (was.has(key)) continue;
      if (this.combo.includes(key)) {
        if (!chord) this.pending.add(key);
      } else this.emit(key);
    }
    for (const key of was)
      if (!next.has(key) && this.pending.has(key)) this.fire(key);
    if (this.repeat && pressed.length === 1 && directions.includes(pressed[0])) this.hold(pressed[0]);
  }
  fire(k: string) {
    this.pending.delete(k);
    this.emit(k);
  }
  clear() {
    this.pending.clear();
  }
}

export const htpcDefaults: Record<string, string> = {
  a: "select",
  b: "back",
  x: "playPause",
  y: "menuMedia",
  up: "up",
  down: "down",
  left: "left",
  right: "right",
  lb: "previous",
  rb: "next",
  menu: "pause",
  back: "settings",
};
const commonKeys = {
  playPause: "Space",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  settings: "KeyQ",
  pause: "KeyP",
};
export const workoutKeys: Record<string, string> = {
  ...commonKeys,
  less: "Minus",
  more: "Equal",
  reset: "Digit0",
  previous: "BracketLeft",
  mini: "KeyM",
  back: "",
};
export const mediaKeys: Record<string, string> = {
  ...commonKeys,
  mute: "KeyM",
  subs: "KeyS",
  previous: "PageDown",
  next: "PageUp",
  back: "Backspace",
};
export const htpcKeys: Record<string, string> = {
  ...commonKeys,
  select: "Enter",
  back: "Backspace",
  menuMedia: "KeyM",
  home: "KeyH",
  volumeUp: "Equal",
  volumeDown: "Minus",
  subs: "KeyS",
  audio: "KeyA",
  previous: "PageDown",
  next: "PageUp",
  info: "KeyI",
  stopMedia: "KeyX",
};
export const buttonNames: Record<string, string> = {
  a: "A",
  b: "B",
  x: "X",
  y: "Y",
  up: "D-pad ↑",
  down: "D-pad ↓",
  left: "D-pad ←",
  right: "D-pad →",
  lb: "LB",
  rb: "RB",
  back: "View",
  menu: "Menu",
};
export const controlDefaults = {
  combo: "Shift+Tab",
  padCombo: "lb+rb",
  workoutMap: defaults,
  mediaMap: mediaDefaults,
  htpcMap: htpcDefaults,
  workoutKeys,
  mediaKeys,
  htpcKeys,
};
export const layouts = ["workout", "htpc", "media"] as const;
export type Layout = (typeof layouts)[number];
export type Controls = typeof controlDefaults;

// Menus always use the physical buttons, even if a ride or Plex layout
// remaps them. A switch chord is consumed as a single event by Pads.
export function padEvent(
  key: string,
  controls: Controls,
  layout: Layout,
  riding: boolean,
  quick: boolean,
) {
  if (key === "switch") return { type: "action", action: "switch" } as const;
  if (quick || (!riding && layout === "workout"))
    return { type: "navigate", key, quick } as const;
  return { type: "action", action: controls[`${layout}Map`][key] } as const;
}

export function accelerator(
  code: string,
  ctrl = false,
  alt = false,
  shift = false,
) {
  return (
    (ctrl ? "Ctrl+" : "") + (alt ? "Alt+" : "") + (shift ? "Shift+" : "") + code
  );
}
export function validKey(key: string) {
  return (
    typeof key === "string" &&
    /^(Ctrl\+)?(Alt\+)?(Shift\+)?(Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Space|Enter|Backspace|Tab|Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown|Minus|Equal|Bracket(Left|Right)|Semicolon|Quote|Backquote|Backslash|Comma|Period|Slash|Insert|Delete|Numpad([0-9]|Add|Subtract|Decimal|Enter|Multiply|Divide))$/.test(
      key,
    ) &&
    ![
      "Tab",
      "Alt+F4",
      "Ctrl+KeyW",
      "Ctrl+KeyR",
      "Ctrl+Shift+KeyR",
      "Ctrl+KeyQ",
      "Alt+Tab",
    ].includes(key)
  );
}
const aliases: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Minus: "−",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Semicolon: ";",
  Quote: "'",
  Backslash: "\\",
  Backquote: "`",
  Comma: ",",
  Period: ".",
  Slash: "/",
};
export const keyLabel = (code: string) =>
  code
    ? code
        .split("+")
        .map((k) => aliases[k] ?? k.replace(/^(Key|Digit)/, ""))
        .join(" + ")
    : "Unbound";
export function loadControls(source: Partial<Controls> = {}): Controls {
  const next = structuredClone(controlDefaults);
  if (source.combo && validKey(source.combo)) next.combo = source.combo;
  const combo =
    typeof source.padCombo === "string" ? source.padCombo.split("+") : [];
  if (
    combo.length === 2 &&
    combo[0] !== combo[1] &&
    combo.every((k) => Object.hasOwn(buttonNames, k))
  )
    next.padCombo = combo.join("+");
  for (const context of layouts) {
    const map = `${context}Map` as const;
    const keys = `${context}Keys` as const;
    const used = new Set([next.combo]);
    for (const button of Object.keys(buttonNames)) {
      const a = source[map]?.[button];
      if (
        typeof a === "string" &&
        (a === "" || a === "switch" || Object.hasOwn(next[keys], a))
      )
        next[map][button] = a;
    }
    for (const action of Object.keys(next[keys])) {
      const value = source[keys]?.[action];
      const key =
        value === "" || (value && validKey(value)) ? value : next[keys][action];
      next[keys][action] = used.has(key) ? "" : key;
      used.add(key);
    }
  }
  return next;
}
// A binding is unique within one destination. The same key can still be used
// in another view. The focus shortcut must remain accessible in every view.
export function bindKey(
  current: Controls,
  context: Layout,
  action: string,
  key: string,
) {
  if (key && !validKey(key))
    throw Error("Choose a letter, number, arrow, function or navigation key.");
  if (action === "switch") {
    if (!key) throw Error("Choose a shortcut to switch controls.");
    return loadControls({ ...current, combo: key });
  }
  if (key === current.combo)
    throw Error("That shortcut switches controls. Change it first.");
  const id = `${context}Keys` as const;
  const keys = { ...current[id] };
  if (!Object.hasOwn(keys, action)) throw Error("Unknown action");
  for (const name in keys) if (keys[name] === key) keys[name] = "";
  keys[action] = key;
  return loadControls({ ...current, [id]: keys });
}
