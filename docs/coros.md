# The connection to COROS

Aero loads finished workouts from COROS without Intervals.icu between them. COROS offers this to every app as an MCP server, without an application: [developer documents](https://github.com/coroslab/COROS-MCP/blob/main/docs/en/developers.md), [tools](https://github.com/coroslab/COROS-MCP/blob/main/docs/en/tools.md).

**Not tried with a real account yet.** The sign-in was checked against COROS up to its own sign-in page. Everything after that page was only tested with a stand-in (`tests/fake-coros.mjs`).

## What comes in

- The finished workouts of the last 90 days, and then new ones. Each is a FIT file, from which Aero reads sport, time, distance, calories, power, heart rate and cadence, but no places.
- They are in the rider's history with those from Intervals.icu, and go to the account as the same short rows (`past.mjs`). Their ids begin with `coros-`.
- The load comes from the power for a ride, from the pace for a run on the road and a swim, as in the plan, and from the heart rate for everything else. The load that COROS has isn't used, as it has another scale.
- A workout that Intervals.icu or Aero has too isn't loaded, and is there only once. If Intervals.icu brings it later, that one stays. A day that Strava keeps to itself is filled by the one from COROS.
- A ride keeps its seconds on the device for 28 days, to compare it with the plan.
- A workout that was deleted at COROS goes here too.

## Limits

| | |
| --- | --- |
| Between two looks that nobody asked for | 1 hour |
| Files in 24 hours | 50 for all apps of a rider, of which Aero takes 40. The newest come first, and the rest the next day |
| Workouts in one answer | 20. Aero asks for shorter times until it has all |

## How the sign-in works

- OAuth with PKCE, without a secret. Aero registers itself with the address to come back to, and the same address gets the same number again.
- The desktop's service opens a page at `127.0.0.1` for the time of the sign-in (`coros.py`). On Android, the browser comes back over `/coros` on Aero's server, which opens the app (`mobile/coros.ts`). **The server has to have that page before an Android app with this connection is published.**
- The login is in the vault of this device, next to the other keys. Every renewal ends the one before, so it can't be shared with other devices. Each device signs in by itself, and the workouts come to all of them through the account.
- The login lasts 180 days after its last renewal. Aero renews it once its 30 days are nearly over.
- Only the four addresses in `shared/coros.ts` get it. The service on the computer and the phone refuse any other.
- **Disconnect** ends it at COROS, and removes its workouts on every device.
- With another Aero account on the device, nothing is loaded until the rider signs in to COROS again.

## The plan on the watch

Not built. COROS can add a workout to its calendar for the next 90 days and change it, but not move or delete it, and it can't take swims. How a workout has to look is only in the list of tools that COROS shows after a sign-in.
