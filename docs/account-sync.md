# Account sync

One account for a rider, with the same profile, plan, workouts and rides on every
phone and computer.

- `server/`: the service and its PostgreSQL database
- `shared/account.ts`: what syncs, and the sync itself, for both apps
- `shared/checks.ts`: what the apps accept from an account or a backup

The account is optional. Riders sign in at the first start or in the
settings, under **Account and sync** on the computer and **Aero account** on Android.

## In the apps

| File | |
| --- | --- |
| `Account.jsx` | The screens |
| `account.mjs` | Who is signed in, and when it syncs |
| `saved.mjs` | Saves the settings, and notes what the rider changed for the next sync |
| `mobile/account.ts` | Android: the requests, the rides, and the key in the Keystore |
| `account.py` | Desktop: the same, with the key in `account.json`, which only its user can read |

Aero syncs when it starts, five seconds after a change, when it comes to the front, when
the connection is back, and every five minutes on screen. It never syncs during a ride,
only after the ride is saved. When a sync fails, the next one goes on where it stopped.

The key never reaches the screens. Signing out leaves the rides on the device. Before
another rider's account takes them over, Aero asks.

## What syncs

| Item | One for each | Value |
| --- | --- | --- |
| `profile` | group of fields | Name, FTP, weight, heart rates, experience, levels, units, whether the space game is on, and whether the plan goes to Intervals.icu |
| `favorite` | workout | `true` |
| `plan` | rider (`current`) | The plan's settings and phases |
| `day` | date | The workout, and its place in the plan |
| `workout` | custom or imported workout | The whole workout. An edited one has a new id (`custom.mjs`) |
| `ride` | finished ride | The summary. Its recording is a separate file |
| `past` | month (`2019-07`) | What Intervals.icu has of that month: a row with the day, name, sport, time, distance and load of each activity (`past.mjs`) |
| `space` | entry in the log book of the space game | What it paid or cost. A new device gets a year of them in under 0.2 MB |

The login to Intervals.icu, its API key, syncs too, but apart from the items. See below.

These stay on the device: the keys for the AI coach, paired sensors and trainer, sound and pedal
settings, whether Intervals.icu and the AI coach are on, the unfinished ride, and the downloaded library.

## Tables

- `accounts`: email, password hash, the newest version number, and when the rider agreed to the terms
- `devices`: every phone or computer that is signed in, each with a key of its own
- `items`: everything in the table above, with a version and the time of the change
- `recordings`: the seconds of each ride, compressed
- `logins`: the login to Intervals.icu, encrypted

A new kind of item needs no change to the database or the server. An older app keeps
what it doesn't know, and doesn't show it.

## Rules

1. **Everything new has a higher version.** A device remembers the version it has, and
   asks for what is above it.
2. **Different changes are both kept.** A new weight on the phone and a new FTP on the
   computer don't affect each other.
3. **For the same item, the later change stays**, whichever device syncs first. A device
   sends how long ago the change was, so a wrong clock does no harm.
4. **A change to what the device had just loaded always counts.**
5. **The first device sets the profile and the plan.** A second one takes them over, and
   adds its rides, workouts and favorites.
6. **Only the rider deletes.** Something that is missing on a device without being removed
   there comes back. A ride that the rider deletes goes from the account and from every
   device. Restoring a backup on the phone that deleted it brings it back.
7. **A new plan replaces the old one as a whole.** Past days and workouts that the rider
   chose stay.
8. **A ride shows up only together with its recording.**

## The history from Intervals.icu

Aero loads every activity once, year by year from the newest, back to 2000. It goes on where it
stopped, and never during a ride. After that it only asks for the last 90 days, and for everything
again after 30 days or with **Import now**, because old activities can change there too.

- The account has the summary of each activity. Its seconds and its map stay on Intervals.icu, and
  load when the rider opens one.
- Activities from Strava aren't in the account. Intervals.icu shares only their day, and that stays
  on the device.
- **Disconnect** removes the history from every device and from the account.
- It doesn't go to another account that signs in on the same device.
- An older app keeps the items and shows the last 90 days as before.

What it takes up, measured with made-up activities on the real server. An account has 100 MB.

| History | Activities | In the account |
| --- | --- | --- |
| 2 years, every second day | 344 | 29 KB |
| 9 years, every second day | 1,584 | 129 KB |
| 10 years, every day | 3,654 | 300 KB |
| 20 years, twice a day | 14,612 | 1.1 MB |

New activities don't add old copies: a month is one item, which the next save replaces. So there
is no limit in years. `server/tests/sync.test.ts` fails if 20 years take more than 2 MB.

## The login to Intervals.icu

Whoever has the key can read and change everything that the rider has on Intervals.icu. So it
isn't one of the items, which the database has as they are, and which older apps keep without
knowing them.

- The server encrypts it (AES-256-GCM) with `LOGIN_SECRET`, which isn't in the database. A copy
  of the database or a backup opens nothing. Whoever runs the server can still read it.
- On a device it's only in the vault: `credentials.bin` on the desktop, the Keystore on Android.
  The settings only have its version.
- Only a login that Intervals.icu took goes to the account. A typo stays where it is.
- Disconnecting counts for every device. A device that lost its vault gets the login again.
- After somebody else's account was on a device, its login doesn't go to the new one until the
  rider connects it again.
- **Use Intervals.icu** and **Upload rides** stay a choice for each device. **Send plan** counts
  for all of them, because the plan is the same one ([the plan on a watch](plan-on-a-watch.md)).
- Without `LOGIN_SECRET`, or on an older server, each device keeps its own login as before.

## API

All but the first five need `Authorization: Bearer <key>`. Errors are `{"error": "…"}` with
a text for the rider.

| Request | |
| --- | --- |
| `POST /v1/faults` | An error report, without a key: see [Error reports](error-reports.md) |
| `POST /v1/codes` | Email a code: `email`, and `for` an `account` or a `password` |
| `POST /v1/accounts` | Create an account: `email`, `password`, `code`, `device`, `agreed` → `key`, `account` |
| `POST /v1/password` | Replace a forgotten password: the same → `key`, `account`. Signs out all devices |
| `POST /v1/devices` | Sign in: `email`, `password`, `device` → `key`, `account` |
| `GET /v1/account` | Email, devices and space used |
| `DELETE /v1/devices/{id}` | Sign out a device; `this` for the one that asks |
| `PUT /v1/account/password` | Change the password: `current`, `password`. Signs out the other devices |
| `POST /v1/account/delete` | Delete the account and all its data: `password` |
| `POST /v1/sync` | Send changes and get what is new |
| `POST /v1/logins/intervals` | The login: `since`, and with a change `login` and `age` → `version`, and `login` if it's news |
| `PUT`, `GET /v1/recordings/{ride}` | A ride's recording |

Passwords are stored as scrypt hashes and keys as SHA-256 hashes. After too many tries,
sign-in stops for 15 minutes. Web pages can't use the API.

A code has 8 digits, works once and for 15 minutes, and stops after five wrong tries. The
app never says whether an address has an account. The email does.

## Privacy policy and terms

The server shows `pages/privacy.md` at `/privacy` and `pages/terms.md` at `/terms`. The apps open
them from **About** and when someone creates an account, and the page that Health Connect shows
(`public/privacypolicy.html`) links to the privacy policy. Change the text when Aero starts to
keep or send something else, with the date at the top.

The switch under a new account is off until the rider turns it on, because heart rate and how
someone feels are health data. `agreed_at` in `accounts` has the time, and the history of the
files on GitHub has the text of that day. It is empty for accounts from before version 0.5.8.

The apps open the pages of the address in `shared/keys.ts`, also with another `VITE_ACCOUNT_SERVER`.

## Running it

The apps use the address in `shared/keys.ts`. For a server of your own, build them with
`VITE_ACCOUNT_SERVER=https://…`.

| Variable | |
| --- | --- |
| `DATABASE_URL` | The PostgreSQL database. Its tables are created on start |
| `RESEND_API_KEY` | For the emails, from [Resend](https://resend.com). Without it, nobody can create an account |
| `MAIL_FROM` | The sender, such as `Aero <aero@example.com>`. Its domain has to be verified at Resend |
| `MAIL_TO_LOG` | `1` on a [test copy](#test-copy): its emails, with the codes, are in its log. The real server doesn't start with it |
| `LOGIN_SECRET` | Encrypts the logins to Intervals.icu. 32 random characters or more, such as from `openssl rand -hex 32`. With another one, the devices fill them in again |
| `OWNER_NAME`, `OWNER_CONTACT` | Who runs the server, and an email address or a page to reach them. Both are in the privacy policy and the terms. Without them, those name the project on GitHub |
| `FAULTS_TO` | The email address that hears about new errors, once an hour at most. Without it, they are only in the database |
| `QUOTA_MB` | Space for each account. 100 if not set, which is thousands of hours of rides |

```sh
cd server
npm install
DATABASE_URL=postgres://… RESEND_API_KEY=… MAIL_FROM=… npm start
TEST_DATABASE_URL=postgres://… npm test   # Creates databases of its own, and removes them
```

`npm test` also runs both apps' own code against the server, and needs Python with the
packages in `requirements.txt` for it (`PYTHON=…` picks one). `tests/account-server.mjs` is a
server for the Android emulator.

The database has no backups by itself. Every device keeps a full copy of the rider's data,
and fills an empty account again.

## Test copy

Changes to sign-in are tried on a copy with a database of its own, never with riders' data. It is
the environment `test` of the Railway project, next to `production`.

- `MAIL_TO_LOG=1` and a `LOGIN_SECRET` of its own. No `RESEND_API_KEY`, so it emails nobody. Use
  made-up addresses: they are in its log.
- It runs the commit that it was last given, from any branch. It doesn't follow `main`.
- Both of its services sleep when nobody uses them, so the first answer takes longer.

Aero with the copy, in a folder of its own. Without that, the computer's rides would go to the copy:

```sh
VITE_ACCOUNT_SERVER=https://… npm run build
AERO_TEST=/tmp/aero-copy npm start
```

## Not in yet

- **Another email address** for an account that exists.
- **More than one server.** The limit on sign-in tries is in the memory of one.
- **Encryption that hides the data from the owner of the server.** Whoever runs it can
  read the database.
