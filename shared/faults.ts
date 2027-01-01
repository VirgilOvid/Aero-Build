// What an error report says: which version failed, and where in the program. Nothing of the
// rider's can be in it, so a message only stays when it has nothing but words of the program.
// The server checks the same again (server/faults.ts).

export type Fault = {
  version: string;
  app: "desktop" | "phone";
  /** Such as "Windows" or "Android 16" */
  system: string;
  /** Such as "TypeError" */
  kind: string;
  text: string;
  /** The functions that were running, the last one first: "save App-1a2b.js:12:345" */
  place: string[];
};

const MOST = 12; // As in server/faults.ts
const NAME = "[\\w$.]{1,60}";
/** Messages of the browser itself. All others can quote a workout, a note or a name. */
const PLAIN = [
  /^Cannot (?:read|set) properties of (?:undefined|null)(?: \((?:reading|setting) '[\w$]{1,40}'\))?/,
  new RegExp(`^${NAME} is not (?:a function|defined|iterable|a constructor)`),
  new RegExp(`^Cannot access '${NAME}' before initialization`),
  /^Minified React error #\d+/,
  /^Maximum call stack size exceeded/,
  /^Invalid (?:array length|time value|count value)/,
  /^Object has been destroyed/,
  /^Out of memory/,
];

/** Errors that say nothing about the program: no connection, or something was stopped. */
export const isNoise = (error: unknown) => {
  const { name = "", message = "" } = (error ?? {}) as Partial<Error>;
  return (
    /^(AbortError|TimeoutError|NetworkError|QuotaExceededError)$/.test(name) ||
    /^(Failed to fetch|Load failed|NetworkError|ResizeObserver loop)/.test(message)
  );
};

/** "    at save (http://127.0.0.1:1234/assets/App-1a2b.js:12:345)" → "save App-1a2b.js:12:345".
 * Only the name of a file, because its folder can have the name of the rider. */
function frame(line: string) {
  const [, file, at] = /([\w.-]{1,60}?):(\d{1,7}:\d{1,7})\)?$/.exec(line.trim()) ?? [];
  if (!file) return "";
  const name = new RegExp(`^at (?:async |new )?(${NAME}) \\(`).exec(line.trim())?.[1];
  return [name, `${file}:${at}`].filter(Boolean).join(" ");
}

/** `parts` is React's list of the components around the one that failed. */
export function describe(error: unknown, parts = ""): Pick<Fault, "kind" | "text" | "place"> {
  const { name, message, stack } = (error ?? {}) as Partial<Error>;
  const text = String(message ?? "");
  const frames = (lines: string) => lines.split("\n").map(frame).filter(Boolean);
  const around = frames(parts).slice(0, MOST / 2);
  return {
    kind: /^[A-Za-z]{1,40}$/.test(name ?? "") ? name! : "Unknown",
    text: PLAIN.map((known) => known.exec(text)?.[0]).find(Boolean) ?? "",
    // The message comes first in a stack, and can have a line that looks like one of it.
    place: [...frames(String(stack ?? "").replace(text, "")).slice(0, MOST - around.length), ...around],
  };
}

/** Python's own description of an error, from the computer's service: its files, lines and
 * functions, and the kind of error. */
export function describePython(output: string): Pick<Fault, "kind" | "text" | "place"> | null {
  const last = output.lastIndexOf("Traceback (most recent call last)");
  if (last < 0) return null;
  const lines = output.slice(last).split(/\r?\n/);
  const place = lines.flatMap((line) => {
    const [, file, at, name] = /^ {2}File "(?:.*[\\/])?([\w.-]{1,60})", line (\d{1,7}), in ([\w<>]{1,60})/.exec(line) ?? [];
    return file ? [`${name!.replace(/[<>]/g, "")} ${file}:${at}`] : [];
  });
  const kind = lines.slice(1).map((line) => /^(?:[\w.]+\.)?([A-Za-z]\w{0,39})(?::|$)/.exec(line)?.[1]).find(Boolean);
  return { kind: kind ?? "Unknown", text: "", place: place.reverse().slice(0, MOST) };
}

/** From the browser's name for itself. */
export function systemOf(agent: string) {
  const [, name, version] = /(Android|iPhone OS) (\d+)/.exec(agent) ?? [];
  if (name) return (name === "Android" ? "Android " : "iOS ") + version;
  return /Windows/.test(agent) ? "Windows" : /Mac OS/.test(agent) ? "Mac" : "Linux";
}
