// Reports of errors in Aero. The first error asks whether to send them, and the answer stays on
// this device. Who doesn't want them keeps nothing. main.tsx notes what fails, and useFaults.js
// asks and sends.
import { describe, isNoise } from "./shared/faults.ts";

const MOST = 5;
const NEW = { waiting: [], sent: [] };

/** `may` is true, false, or undefined before the question. `sent` has what went out already, so
 * that an error that comes back every day is one report. `read` and `write` keep all of it. */
export function createFaults({ read, write }) {
  /** `about` is this Aero, `call` sends a report, and `question` asks for the rider's yes. */
  let given = {};
  const heard = new Set();
  let busy = false;
  let now = null;
  const get = () => (now ??= { ...NEW, ...read() });
  function change(values) {
    now = { ...get(), ...values };
    write(now);
    for (const listener of heard) listener();
  }

  function add(fault) {
    const { may, waiting, sent } = get();
    const whole = { ...given.about, ...fault };
    const id = [whole.version, whole.kind, whole.text, whole.place[0]].join(" ");
    if (may === false || waiting.length >= MOST || sent.includes(id) || waiting.some((one) => one.id === id)) return;
    change({ waiting: [...waiting, { id, fault: whole }] });
  }
  async function send() {
    if (busy) return;
    busy = true;
    try {
      for (let next; (next = get().waiting[0]); ) {
        await given.call(next.fault).catch((e) => {
          // The server will never take this one.
          if (!/Unreadable request$/.test(e.message)) throw e;
        });
        const { waiting, sent } = get();
        change({ waiting: waiting.filter(({ id }) => id !== next.id), sent: [...sent, next.id].slice(-50) });
      }
    } catch {
      // No connection. It goes out after the next start.
    } finally {
      busy = false;
    }
  }
  function allow(may) {
    change({ may, ...(!may && { waiting: [] }) });
    return may ? send() : undefined;
  }
  return {
    setup: (values) => Object.assign(given, values),
    get,
    subscribe(listener) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
    add,
    /** `parts` is React's list of the components around it. */
    note(error, parts) {
      if (isNoise(error)) return;
      const fault = describe(error, parts);
      if (fault.place.length) add(fault);
    },
    /** When there is time for it. */
    async settle() {
      const { may, waiting } = get();
      if (!waiting.length || busy) return;
      if (may !== undefined) return send();
      busy = true;
      const yes = await given.question().finally(() => (busy = false));
      await allow(yes);
    },
    allow,
  };
}

const KEY = "aero-faults"; // For this device, whoever rides.

export const faults = createFaults({
  read() {
    try {
      return JSON.parse(localStorage.getItem(KEY));
    } catch {
      return null;
    }
  },
  write(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {}
  },
});
