// Finds Bluetooth sensors by listening. One scan fills the rider's list and
// waits for the sensors that Aero remembers, so a sleeping sensor never holds
// up another one.
import { identify } from "./inputs.ts";
import { ROLES } from "./protocol.ts";
import type { Advert, Pace, Radio, Trainer } from "./trainer.ts";

const KEY = "aero:sensors";
/** Seconds. */
const LIVE = 120;
const EAGER = 120;
const FADE = 20;
const RECHECK = 10;

/** Watches change this kind of address again and again (resolvable private). */
const rotates = (address: string) => /^[4-7][0-9a-f](:[0-9a-f]{2}){5}$/i.test(address);

type Known = { address: string; name: string; roles: string[]; zwiftKind?: string };

export class Finder {
  trainer: Trainer;
  radio: Radio;
  storage: Pick<Storage, "getItem" | "setItem">;
  /** Whether a scan can start now. Must not show a permission prompt. */
  ready: () => Promise<boolean>;
  /** Whether the app is on screen, and whether a ride is open. */
  screen: () => boolean;
  ride: () => boolean;

  live = false;
  liveUntil = 0;
  eagerUntil = 0;
  adverts = new Map<string, Advert & { at: number }>();
  /** Seconds that a scan was running, so that a pause doesn't age the list. */
  listened = 0;
  ticked = 0;
  checked = -Infinity;
  waitingFor = "";
  blocked = false;

  constructor(
    trainer: Trainer,
    on: Pick<Finder, "storage" | "ready" | "screen" | "ride">,
  ) {
    this.trainer = trainer;
    this.radio = trainer.radio;
    this.storage = on.storage;
    this.ready = on.ready;
    this.screen = on.screen;
    this.ride = on.ride;
    this.radio.heard = (advert) => this.heard(advert);
    this.restore();
    trainer.assigned = () => this.save();
  }

  restore() {
    const { listing, wanted } = this.trainer;
    try {
      const saved: Record<string, Known> = JSON.parse(this.storage.getItem(KEY) ?? "{}");
      for (const [role, { address, ...row }] of Object.entries(saved)) {
        wanted[role] = address;
        listing[address] = { ...row, source: "Remembered", rssi: null };
      }
    } catch {
      // Damaged data. The rider can connect the sensors again.
    }
  }

  save() {
    const { listing, wanted } = this.trainer;
    const known = Object.entries(wanted).map(([role, address]) => {
      const { name = address, roles = [], zwiftKind } = listing[address] ?? {};
      return [role, { address, name, roles, zwiftKind }];
    });
    this.storage.setItem(KEY, JSON.stringify(Object.fromEntries(known)));
  }

  /** The rider's scan. It ends by itself after two minutes. */
  scan(on: boolean) {
    if (on) {
      this.adverts.clear();
      this.prune();
      this.liveUntil = this.trainer.clock() + LIVE;
    }
    this.live = on;
    return this.tick();
  }

  status() {
    const { listing } = this.trainer;
    const found = [...this.adverts.keys()].map((address) => [address, listing[address]]);
    return { scanning: this.live, found: Object.fromEntries(found) };
  }

  /** The roles that wait for a Bluetooth sensor. */
  private missing() {
    const { clients, wanted } = this.trainer;
    return Object.keys(wanted).filter(
      (kind) => !wanted[kind].startsWith("ant:") && !clients[kind]?.isConnected,
    );
  }

  private heard(advert: Advert) {
    const { address } = advert;
    const { listing, wanted } = this.trainer;
    if (this.sameWatch(advert)) {
      listing[address] = listing[wanted.belt];
      delete listing[wanted.belt];
      wanted.belt = address;
      this.save();
    }
    if (Object.values(wanted).includes(address)) {
      if (this.missing().some((kind) => wanted[kind] === address)) this.wake(address);
      return;
    }
    if (!this.live) return;
    const before = this.adverts.get(address);
    const all = {
      ...advert,
      name: advert.name || before?.name,
      uuids: [...new Set([...(before?.uuids ?? []), ...advert.uuids])],
      manufacturer: { ...before?.manufacturer, ...advert.manufacturer },
      at: this.listened,
    };
    const roles = all.uuids.map((u) => ROLES[u.toLowerCase()]).filter(Boolean);
    const row = identify(all, [...new Set(roles)].sort());
    if (!row.roles.length && !all.name) return;
    this.adverts.set(address, all);
    listing[address] = { ...row, source: "Live", rssi: advert.rssi ?? null };
  }

  /** Whether this is the rider's watch under a new address. */
  private sameWatch({ address, name, uuids }: Advert) {
    const { listing, wanted } = this.trainer;
    const known = wanted.belt ?? "";
    return (
      address !== known &&
      rotates(address) &&
      rotates(known) &&
      !!name &&
      name === listing[known]?.name &&
      uuids.some((id) => ROLES[id.toLowerCase()] === "belt") &&
      this.missing().includes("belt")
    );
  }

  private wake(address: string) {
    this.trainer.awake.add(address);
    void this.trainer.maintain();
  }

  /** Forgets devices that are neither on the list nor assigned. */
  private prune() {
    const { listing, wanted } = this.trainer;
    const kept = new Set([...this.adverts.keys(), ...Object.values(wanted)]);
    for (const address of Object.keys(listing))
      if (!address.startsWith("ant:") && !kept.has(address)) delete listing[address];
  }

  /** Decides whether to listen, and how hard. Call once a second. */
  async tick() {
    const { trainer, radio } = this;
    const now = trainer.clock();
    if (radio.listening) this.listened += now - this.ticked;
    this.ticked = now;
    if (now >= this.liveUntil || trainer.owner || !this.screen()) this.live = false;
    if (this.live) {
      for (const [address, { at }] of this.adverts)
        if (this.listened - at > FADE) this.adverts.delete(address);
      this.prune();
    }
    const waitingFor = this.screen() || this.ride() ? this.missing().join() : "";
    if (waitingFor !== this.waitingFor) this.eagerUntil = now + EAGER;
    this.waitingFor = waitingFor;

    if (!this.live && !waitingFor) return radio.listen(null);
    if (!(await this.ready())) {
      this.blocked = true;
      this.live = false;
      return radio.listen(null);
    }
    if (this.blocked) {
      this.blocked = false;
      this.eagerUntil = now + EAGER;
      trainer.nextRetry = {};
    }
    radio.listen(this.pace(now));
    if (!waitingFor) return;
    if (now - this.checked >= RECHECK) {
      this.checked = now;
      // A sensor that the phone already holds doesn't advertise.
      const held = await radio.connected().catch((): string[] => []);
      for (const kind of this.missing())
        if (held.includes(trainer.wanted[kind])) trainer.awake.add(trainer.wanted[kind]);
    }
    void trainer.maintain();
  }

  private pace(now: number): Pace {
    if (this.live) return "fast";
    if (now >= this.eagerUntil) return "slow";
    // Leave the radio some time for the trainer during a ride.
    return this.trainer.owner ? "medium" : "fast";
  }
}
