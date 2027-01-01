# The connection to Intervals.icu

Riders sign in to Intervals.icu in their browser and allow Aero there, without pasting a key. The [API terms](https://www.intervals.icu/api-terms/) of Intervals.icu ask for this from apps with many riders since December 31, 2026.

Until Aero is registered there, `ICU_APP` in `shared/icu.ts` is empty, and the apps ask for the rider's own API key as before.

## Register Aero

1. Sign in to Intervals.icu with the account that should own Aero there, and open `https://intervals.icu/oauth/apply`.
2. Enter these as redirect addresses, exactly as they are here:
   - `http://127.0.0.1/intervals` for the desktop. Intervals.icu ignores the port, and Aero takes any that is free.
   - `https://accounts-production-4ac6ff4e.up.railway.app/intervals` for Android.
3. The privacy policy is at `https://accounts-production-4ac6ff4e.up.railway.app/privacy`.
4. Once it's approved, open the page of the app there. Mark it as a **public client**, and turn on **Require PKCE**. Aero has no secret, because everybody could read it in the app.
5. Try it on a computer, before any release: start Aero with `AERO_ICU_APP` set to the number (`client_id`) of the app, and connect.
6. Put the number into `ICU_APP` in `shared/icu.ts`. It isn't secret.

With another address of the account server, the address for Android changes too.

## What riders allow

| | |
| --- | --- |
| `ACTIVITY:WRITE` | Load activities, and upload rides |
| `WELLNESS:READ` | Fitness, sleep and heart rate at rest |
| `CALENDAR:WRITE` | Planned workouts in the calendar |
| `SETTINGS:READ` | FTP, threshold paces, weight and heart rates |

## How it works

- The desktop's service opens a page at `127.0.0.1` for the time of the sign-in (`icu_login.py`). It takes only the answer that belongs to this sign-in.
- On Android, the browser comes back over `/intervals` on Aero's server. That page opens the app (`mobile/icuLogin.ts`). The code in its address opens nothing without what the app kept.
- The login is saved where the key was, and goes to the rider's other devices in the same way. Aero before 0.5.8 can't use it.
- **Disconnect** also ends it at Intervals.icu.
- Riders who connected with a key keep it until they choose **Sign in** under Connections.
- When Intervals.icu asks for a pause (HTTP 429), Aero waits as long as it says, or 15 minutes.
- The iPhone app needs `app.aero.trainer` as a URL scheme in its `Info.plist`.
