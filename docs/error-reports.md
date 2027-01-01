# Error reports, and an alert when the server is down

## Errors in the apps

When something fails that Aero didn't expect, it notes the error, and asks once: **Send error reports?** The answer is for that device. **Send error reports** in **About** changes it. After a no, Aero keeps nothing. It never asks or sends during a ride, and nothing waits for the answer.

A report has only this:

```json
{
  "version": "0.5.8",
  "app": "phone",
  "system": "Android 16",
  "kind": "TypeError",
  "text": "Cannot read properties of undefined (reading 'steps')",
  "place": ["SportLibrary App-CMnmC3LH.js:12:3456"]
}
```

- `text` is there only for the messages of the browser that quote nothing but the program. Others can have the name of a workout or a note in them, and `place` leads to them anyway.
- `place` has the functions that were running, the last one first. They keep their names in the built app, because `vite.config.js` leaves them as they are.
- There is no account, name or address in it. The app sends it without the key of the account, and the server takes nothing that has another form (`server/faults.ts`).
- Lost connections aren't errors. Each error goes out once for each version and device.

On the desktop, this also covers the part outside the window, the service for the trainer and sensors, and a window that crashed. These wait in `faults.json` until the next start. A crash of the Android app itself isn't covered. The Play Console shows those, once Aero is there.

## On the server

The table `faults` has each error once, with how often it came and when. An error of the server itself is in there too, with the app `server` and the commit as its version. An error that hasn't come up for 90 days is deleted.

With `FAULTS_TO`, the server emails everything that is new, once an hour at most.

## When the server is down

GitHub asks `/health` every 15 minutes (`.github/workflows/watch-server.yml`). If the server doesn't answer for about three minutes, it opens an issue, which GitHub emails to the people in `PEOPLE`. The issue closes by itself when the server is back. `/health` also asks the database.

- GitHub can start these checks some minutes late.
- It turns them off in a repository without any commit for 60 days. **Actions → Watch the account server → Enable workflow** turns them on again.
- **Run workflow**, in the same place, asks at once.
