import { updateFailure } from "./updates";

/** What the screens show about updates. `latest` is a newer version, if there is one. */
export type State = {
  latest: string;
  /** How much of it is here, while it downloads. */
  percent?: number;
  /** The rider chose the button, so the download shows. */
  asked?: boolean;
  /** It is here, and goes in when Aero closes or restarts. */
  ready: boolean;
  checking: boolean;
  /** A look went well, so without `latest` this is the newest. */
  looked: boolean;
  restarting: boolean;
  error: string;
};
type Parts = {
  /** This copy can install a new version at all, and does it while it closes. */
  canInstall: boolean;
  installsOnQuit: boolean;
  auto: () => boolean;
  find: () => Promise<{ latest?: string; error?: string }>;
  /** Downloads and checks it. Answers with the folder that has it. */
  stage: (tag: string, signal: AbortSignal, percent: (n: number) => void) => Promise<string>;
  /** Throws what the rider can read. */
  install: (folder: string, reopen: boolean) => Promise<void>;
  tell: (state: State) => void;
};

/** Finds a new version, downloads it and installs it, never during a ride. By itself, if the
 * rider wants that, or step by step from the buttons. */
export class Updater {
  state: State = { latest: "", ready: false, checking: false, looked: false, restarting: false, error: "" };
  parts: Parts;
  riding = false;
  private folder = "";
  /** What a ride keeps back: a download, or a look for a new version. */
  private wanted = false;
  private due = false;
  private download?: AbortController;
  constructor(parts: Parts) {
    this.parts = parts;
  }
  private set(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    this.parts.tell(this.state);
    return this.state;
  }
  private get busy() {
    return !!this.download || this.state.ready || this.state.restarting;
  }

  /** `quietly` is Aero's own look. When that fails, it isn't worth a message. */
  async check(quietly = false) {
    if (this.busy || this.state.checking || (quietly && !this.parts.canInstall)) return this.state;
    this.due = quietly && this.riding;
    if (this.due) return this.state;
    this.set({ checking: !quietly, error: "" });
    const { latest = "", error = "" } = await this.parts.find();
    if (this.busy) return this.state;
    this.set({ checking: false, error: quietly ? "" : error, ...(!error && { latest, looked: true }) });
    if (this.state.latest && this.parts.auto()) {
      if (this.riding) this.wanted = true;
      else void this.fetch();
    }
    return this.state;
  }

  async fetch(asked = false) {
    if (!this.state.latest || !this.parts.canInstall || this.busy) return this.state;
    // A ride has the connection and the computer to itself.
    if (this.riding) return this.set({ error: "Finish the ride before updating." });
    this.wanted = true;
    const download = (this.download = new AbortController());
    this.set({ percent: 0, asked, error: "" });
    try {
      this.folder = await this.parts.stage(this.state.latest, download.signal, (percent) => {
        if (percent !== this.state.percent) this.set({ percent });
      });
      this.wanted = false;
      this.set({ percent: undefined, ready: true });
    } catch (err) {
      this.set({ percent: undefined, error: download.signal.aborted ? "" : updateFailure(err) + " Nothing changed." });
      if (!download.signal.aborted) this.wanted = false;
    } finally {
      this.download = undefined;
    }
    return this.state;
  }

  /** A ride stops a download, which starts again after it. */
  ride(active: boolean) {
    const over = this.riding && !active;
    this.riding = active;
    if (active) this.download?.abort();
    else if (over && this.wanted) void this.fetch();
    else if (over && this.due) void this.check(true);
  }

  /** The rider wants it now. Answers with true if Aero has to close for it. */
  async install() {
    if (!this.state.ready || this.state.restarting) return false;
    if (this.riding) {
      this.set({ error: "Finish the ride before updating." });
      return false;
    }
    this.set({ restarting: true, error: "" });
    try {
      await this.parts.install(this.folder, true);
      this.folder = "";
      return true;
    } catch (err) {
      this.set({ restarting: false, error: (err as Error).message });
      return false;
    }
  }

  /** Aero closes. */
  async quit() {
    this.download?.abort();
    const { folder } = this;
    this.folder = "";
    const agreed = this.parts.auto() || this.state.asked;
    if (folder && agreed && this.parts.installsOnQuit && !this.riding) await this.parts.install(folder, false);
  }
}
