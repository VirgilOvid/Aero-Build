# The plan on a watch

**Plan → Send to Intervals.icu** puts the rides, runs and swims of the coming weeks in the calendar of Intervals.icu. From there they go on to a Garmin, a Wahoo, Zwift and whatever else is connected on Intervals.icu. The same switch is in the settings as **Send plan**. It's off at first, and it counts for every device of an Aero account.

## What goes there

- Everything from today on: the plan, and what was put in the calendar by hand. Done workouts stay as they are.
- A change in Aero is there a few seconds later. Once a day Aero also looks whether everything is still there.
- Turned off, the workouts from today on leave the calendar of Intervals.icu. **Disconnect** leaves them there, so turn off the switch first.
- Aero only touches its own workouts. Those from a coach or another app stay.
- A workout that was moved on Intervals.icu stays where it is, until it changes in Aero.

## The steps

Intervals.icu reads a workout from text ([its guide](https://forum.intervals.icu/t/workout-builder-syntax-quick-guide/123701)). `icuPlan.mjs` writes it:

| Workout | Target |
| --- | --- |
| Ride | Watts, from the FTP in Aero, and the cadence if it has one |
| Hard part of a run or swim | One pace, for a km or a mile, 100 m or 100 yd |
| Easy part | A range, as percent of the threshold pace on Intervals.icu. It's the same range of paces that Aero shows |
| Strides, hills, or no race time yet | How it should feel |
| Rest in the pool | A real rest |
| Ramp test | No steps, only its name. It ends when the rider can't go on, and only Aero knows that |

The pause after the last interval is the start of the cool-down, so a run keeps its length.

**Paces need a threshold pace on Intervals.icu**, under its settings for running and for swimming. Without one, a Garmin shows no target ([report](https://forum.intervals.icu/t/130706)). Aero says so below the switch.

## How it stays in step

Each workout has an id from its day, its sport and a code for what is in it, such as `aero-2027-01-05.run-59f548`. What is there with the same id needs nothing. Another id takes the place of the old one, which also makes Intervals.icu send it to the watch again. So two devices never send different things, and nothing is there twice.

The service does it in one go (`calendar` in `aero.py` and `mobile/intervals.ts`): it reads the calendar, adds what is new, and then removes what is old. In this order a lost connection leaves a workout too many, never one too few, and the next time puts it right.

Nothing goes out during a ride, or before the account has synced, because another device can have a newer plan.

## Not tried yet

The calls follow the API description of Intervals.icu, and the tests use a stand-in for it. With a real account, and on a real watch, nobody has tried it.
