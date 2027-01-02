// In-app replacement for the desktop's local HTTP service (aero.py api()).
// Same operation names and response shapes, so the screens stay unchanged.
import { fitExport } from "./fit.ts";
import type { Finder } from "./finder.ts";
import type { Blocker } from "./pairing.ts";
import { Refusal, type Trainer } from "./trainer.ts";


const title = (op: string) =>
  op.replace(/(^|[^a-z])([a-z])/g, (_, before, c) => before + c.toUpperCase());

export function createService(
  trainer: Trainer,
  {
    record,
    intervals,
    catalog,
    coach,
    account,
    icuLogin,
    coros,
    pairing,
    finder,
  }: {
    record: (body: Record<string, any>) => Promise<unknown>;
    intervals: (op: string, body: Record<string, any>) => Promise<unknown>;
    catalog: (body: Record<string, any>) => Promise<unknown>;
    coach: (body: Record<string, any>) => Promise<unknown>;
    account: (body: Record<string, any>) => Promise<unknown>;
    icuLogin?: (body: Record<string, any>) => Promise<unknown>;
    coros?: (body: Record<string, any>) => Promise<unknown>;
    pairing: (fix?: Blocker) => Promise<{ blocker: Blocker }>;
    finder?: Finder;
  },
) {
  const status = () => ({ ...trainer.status(), ...finder?.status(), fitDir: "" });

  /** The left half of a Zwift Ride reports the buttons of both sides. */
  async function linkLeftHalf(right: string) {
    const { listing, wanted } = trainer;
    if (listing[right]?.zwiftKind !== "rideRight") return;
    const left = Object.keys(listing).find((a) => listing[a].zwiftKind === "rideLeft");
    if (left && wanted.playLeft !== left)
      await trainer.connect("playLeft", left).catch(() => {});
  }

  async function handle(op: string, body: Record<string, any>) {
    switch (op) {
      case "status":
        break;
      case "scan":
        if (body.protocol === "ant") return trainer.scan();
        if (body.on && trainer.owner) throw new Refusal("Pause before scanning");
        await finder?.scan(body.on);
        break;
      case "seek":
        trainer.seek();
        return status();
      case "connect":
        await trainer.connect(body.kind, body.address);
        if (body.kind === "playRight") await linkLeftHalf(body.address);
        break;
      case "connect-zwift": {
        const linked = await trainer.linkZwift();
        return { ...status(), linked };
      }
      case "bluetooth":
        return pairing(body.fix);
      case "calibrate":
        // Without a sensor, it stops what runs.
        if (body.kind) await trainer.calibration.start(body.kind);
        else await trainer.calibration.stop();
        break;
      case "route":
        if (!trainer.owner) await trainer.foreground();
        trainer.configure(body);
        break;
      case "control": {
        const powerFrame = await trainer.control(body.owner, body.watts, {
          start: body.start === true,
          motion: body.motion,
        });
        return { ...status(), powerFrame };
      }
      case "record":
        return record(body);
      case "import-files":
        return catalog(body);
      case "athlete":
      case "wellness":
      case "upload":
      case "activities":
      case "streams":
      case "track":
      case "calendar":
        return intervals(op, body);
      case "fit":
        return fitExport(
          (await record({ action: "get", id: body.id })) as Record<string, any> | null,
        );
      case "coach":
        return coach(body);
      case "account":
        return account(body);
      case "icu-login":
        return icuLogin?.(body) ?? {};
      case "coros":
        return coros?.(body) ?? {};
      default:
        throw new Refusal("Unknown operation");
    }
    return status();
  }

  return {
    async call(op: string, body: Record<string, any> = {}) {
      try {
        return await handle(op, body);
      } catch (e) {
        const err = e as Error;
        if (err.name === "TimeoutError")
          throw Error("Timed out. Check the device or network.");
        throw Error(`${title(op)} • ${err instanceof Refusal ? err.message : err.name}`);
      }
    },
  };
}
