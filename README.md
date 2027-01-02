# Aero Trainer 0.5.9

Android builds from GitHub can check for updates in Settings. [Android update and installation guide](docs/android-release.md#in-app-updates-for-github-installs)

**Library → New** builds a workout step by step, or generates some for a type, a length and a style. [Workout styles and rides from other apps](docs/rider-data.md)

Aero is an indoor cycling and training desktop app for Windows, Mac and Linux. It makes plans for cycling, running and triathlon. Choose a workout, ride with a smart trainer or power meter, and keep Plex on a second display. The desktop app starts and stops the local hardware service. The starter workouts, personalized workout generator, local search and recording work without an account.

Aero isn't a medical device. With a heart condition, another illness or an injury, ask a doctor before you train.

![Today with a 60-minute threshold workout and the week](docs/coach.png)

The menu has six pages: **Today**, **Calendar**, **Plan**, **Progress**, **Library** and **Devices**. Your name at the bottom opens **Profile and settings**, where changes save by themselves.

## PowerMatch 0.4.10 · local test build

In **Devices → Trainer control**, choose **PowerMatch** and start with **Balanced**. Choose **Smooth** for smaller corrections or **Responsive** for quicker changes. Pause the ride to change it. Test these settings with [Trainer Check 15](docs/sensor-tests.md) before comparing longer efforts. Hardware validation is pending.

Aero compares the trainer and selected meter over a common time window. It checks cadence and the consistency of the difference before adjusting the ERG target. Short intervals start with the last applied correction scaled to the new target. After steady efforts at two different targets, Aero also tells a fixed watt difference from a percentage. A brief coast or normal pause keeps that correction for the same ride and equipment. Pausing still releases resistance. After more than two minutes of inactivity or a change of trainer, meter, meter slot or response setting, Aero starts fresh. Standard ERG continues to send the prescribed target unchanged.

In **Calendar → Rides**, the menu of a ride has **Save ERG report (CSV)**, which summarizes tracking per hold, and **Save sensors (CSV)**, which includes the selected time-weighted recording, latest raw readings and timed power notifications. These details stay local. FIT and TCX still contain only the selected power stream.

## Linux beta 0.4.8

- Connect up to three independent power meters alongside a trainer in **Devices** or **Quick settings → Sensors**. Each new meter defaults to a free slot. Verify the names on **Power** and **Cadence** before riding.
- Standard ERG sends the workout target directly to the trainer. **Use PowerMatch** makes the selected meter the feedback source. The other meters never change the power target. The display includes a 10-second average during steady meter efforts.
- **Save sensors (CSV)** in the menu of a ride exports one row per active second. It includes device names, readings, ages, workout target and trainer command. Only the primary power stream goes into FIT, TCX, ride statistics and Intervals.icu. Diagnostic exports use local time down to the second.

## Linux beta 0.4.7

Bluetooth devices remain selectable after repeated scans. Manual connections take priority over background retries. If initial Bluetooth setup fails twice, wake the sensor and select **Retry**. Sensors that previously connected still reconnect automatically after a dropout.

## Linux beta 0.4.6

- Open **Devices** or press **Q → Sensors** during a ride. The ride goes on behind the settings. Pause it there to change sensors. Wake your sensors, select **Add a sensor** for Bluetooth or ANT+, and connect each device once. A Bluetooth scan goes on for two minutes, or until you stop it, and you can connect devices while it runs. Its results stay for another minute. Aero remembers connected sensors and reconnects them by itself, also when you wake them long after you opened Aero. A sensor is only forgotten when you disconnect it. Open **Choose sources** to check which device reports each live value. Only Automatic can fall back to another device.
- To calibrate, connect the sensor and open **…** next to it in **Devices**. **Spin down** is for a trainer: ride for 10 minutes first, then follow the steps. **Calibrate** sets the zero offset of a power meter. Some trainers only allow a spin down in the maker's app, and some never need one.
- For a KICKR and a separate crank meter, assign the KICKR as Trainer and the crank as Power meter. Choose Power meter under Cadence. ERG lets you choose which power to record. PowerMatch uses meter power and adjusts resistance only after a stable comparison. Leave the head unit in recording mode with ANT+ where supported.
- Find **Trainer Check** under **Library → More → Source → Trainer tests**. The three original 15, 30 and 45 minute rides are included offline. See the [sensor test guide](docs/sensor-tests.md) for the comparison protocol, source references and remaining hardware checks.

## Linux beta 0.4.5

- **In-app updates** work with the Linux x64 user launcher. Install this version once with `./install-linux.sh` from the extracted Aero folder. GitHub CLI must be signed in to an account with access to the private repository. Linux tar is required.
- In **Profile and settings → About**, choose **Check for updates** → **Download update**. Aero verifies the size and SHA-256 digest reported by GitHub, unpacks a separate copy, and checks the app version. Choose **Restart to update** to switch the launcher and reopen Aero. Finish your ride first. Closing Aero before that step discards the staged download.
- The previous installation stays in the user’s `aero-desktop` directory. Rider data, credentials, and completed rides stay in their existing locations. Portable copies can still open GitHub Releases.

## Linux beta 0.4.4

- **Target** ranks rides near your duration and rewards sustained time at the requested intensity. Try “an hour forty-five endurance” or “an hour thirty threshold”. Workouts may run longer than the target.
- **Maximum** puts the longest rides that fit first. Try “I only have 45 minutes”. **Exact** requires the whole ride to match to the second. Manual ranges and the level and TSS limits still apply.
- **Time in zone** is separate from total duration. Try “two hours with 30 minutes at threshold”. Both are approximate targets. Workout cards show actual work time and difficulty. Threshold counts blocks from 95% through 105% FTP, separately from Sweet Spot.
- **Length** rebuilds the selected Aero workout in 15-minute steps. Most choices span 30 minutes to 3 hours. Galileo, Voyager, Magellan and Rosetta offer longer endurance rides up to 4 hours. Only Spindle Galaxy, NEOWISE and Hydrids have 15-minute primers. VO₂ rides end at 75 minutes, sprints and anaerobic sessions at 60 minutes. In a plan, a longer day keeps the same intervals and gets endurance riding for the rest of its time. For example, Sagitta goes from 5 × 6 minutes at FTP in an hour to 9 × 5 minutes at 96% in 90 minutes. Open **Workout structure and estimates** for the prescription, modeled heart-rate zones and estimated oxygen response. IF and TSS reflect the entire ride. [How the builder works](RESEARCH.md#how-aero-changes-a-workout) explains the assumptions and limits.
- **New → Build workout** opens the editor. Add a warm-up, steady steps, intervals, ramps and a cool-down, then select one in the chart or the list. Drag its marks in the chart to change power and length, or type them: “4:30”, “90 s” or “1 h”. Power is in percent of FTP or in watts, and stays relative to your FTP. A step can repeat, and have a cadence. **Edit a copy**, in the details of any workout, starts from that one.
- **Custom** has the workouts you made and the files you imported. They are part of the account, phone sync and backups. After a change, the days ahead have the new version, and past rides keep the one that was ridden.
- **Rename** in the desktop Library changes the display name for every length of an Aero workout on your profile. **Use default** restores the stellar name. The technical name updates with the intervals. Favorites and plans use a permanent ID.
- **Similar**, in the details of a workout, searches all sources for a similar training focus. Compare easier, harder, shorter or longer rides and return to your filters with **Back to results**.
- The suggestion on **Today** considers progression and readiness. When it is an easy ride because of your recent load, **Ride hard anyway** overrides it. Library searches work independently unless you select **More → Suggested today**.
- On a computer, **Today** also has up to two alternates for a planned ride: the same kind of training, as long and about as hard. The planned ride stays one click away. On a day without a plan, **Train now** has an endurance, a steady and a punchy ride near your levels. They change every day.
- With running as your sport, **Today** has an easy run on a day without a plan, and others to pick from. **Library → Run** has all of them, and **Library → Swim** has swims. Each can be longer or shorter, and go on any day of the calendar. [Runs without a plan](docs/running.md#runs-without-a-plan)

## Linux beta 0.4.3

- **Keep your keys** — Enter your Intervals.icu key under **Profile and settings → Connections**. Aero saves it when you leave the field. It uses the Linux keyring for encryption and refreshes wellness and recent activities on startup. Your FTP stays unchanged. If the keyring is unavailable, unlock it and restart Aero. **Disconnect** and **Remove key** clear a key from the computer. Once Aero is registered at Intervals.icu, riders sign in there instead: see [The connection to Intervals.icu](docs/intervals.md).
- **Keep your profile** — Install updates under the same Linux user. The new build imports the existing profile, calendar, plan details and favorites. These remain under the user's Aero Trainer configuration directory. Ride records stay in `~/.aero`. The Linux service uses your distribution's certificate bundle for HTTPS.
- **Check for updates** — In **About**, select **Check for updates** to compare Linux beta releases. Access to the private repository requires an authenticated GitHub CLI for automatic comparison. You can also open Releases in a browser. Versions 0.4.3 and 0.4.4 require manual installation.
- **Interval cues** — Preview and adjust three countdown beeps in **Profile and settings → Ride** or Quick settings → Workout. The last beep has a higher pitch.
- **Ride screen** — The target, your power and the time left in the interval are in the center. **Ends** is the time of day when the workout finishes. While you ride, the bars at the top and bottom go away after four seconds without input. Any touch, mouse, key or controller input brings them back.
- **Mini window** — During a ride, choose **Mini** or press **M** to float Aero over any app. Drag the six dots to move it. Drag the edges or corners to resize. The strip stacks automatically as it narrows, and the smallest sizes hide the chart. Click **Target** to adjust intensity, either timer to change direction, or the chart scale to cycle through 5 or 15 minutes per division and the whole ride. Choose **Expand**, double-click a noninteractive tile, or press **M** to return. Set **Mini player opacity** in **Profile and settings → Ride** or **Quick settings → Workout**. Some Linux desktop environments manage window stacking and opacity themselves. On Android, a running ride shrinks to a small window when you open another app, or with the button at the top.
- **Optional starts** — Turn on **Start by pedaling** and **Resume by pedaling** independently. Choose power, cadence, both, or wheel speed. The timer needs 10 seconds of continuous readings on the workout screen or 5 seconds after a voluntary pause. The minimums are 5 W, 10 rpm and 2 km/h. A spinning wheel can coast after pedaling stops. A short gap in the readings doesn't start the timer over. After a pause, stop pedaling once. Then pedaling resumes the ride. Signal loss and recovered rides also require Play.

## Other features

- **Plan** previews 4–28 weeks for a goal in cycling, running or triathlon. It asks for your goal, your days and your fitness, then shows how the plan is built. [Running plans](docs/running.md) are for a 5K, a 10K, a half marathon or a marathon, with up to 10 hours of running a week and easy rides on any day, or without the bike. After the race they have one to three easy weeks. [Triathlon plans](docs/multisport.md) have all three sports. [Cycling plans](docs/cycling.md) have their own hard rides for each of eleven goals, a long ride that grows with the plan, and a short opener before the event. Set a ride length for each day, and rides keep it until the taper. Or set your time per week and the days for long rides: long rides get the most of it, more so for goals with long events, and hard rides get what their intervals need. Easy rides of more than an hour and a half build up to their length, by about a tenth a week at most. They start at 70% of it or more, or at your longest ride of the last four weeks if that is more, so the first weeks can have less time than you set. Hard rides start at your level, then the intervals get longer, and after each easy week a little harder. Easy weeks keep the ride lengths of the week before, without hard rides: every ride is endurance at your level, for a rest from the intensity while the aerobic base keeps growing. The taper starts 7 to 14 days before your event: about half the time, the same power in shorter intervals, and nothing long or hard in the last three days. The setup tells you when the plan is a big step from what you ride now, or when its long ride is short for your goal. No hard ride is more than riders of your experience can usually finish, unless your levels show that you can, and a new plan starts a little easier after your FTP has gone up. A new plan replaces the old one from its start date. Workouts that you scheduled yourself stay unless you choose to replace them. Without a plan, the page asks for these steps right away. Once you have a plan, it shows every week and has three buttons. **Pause plan** is for a vacation, an illness or an injury. **Edit plan** changes the goal, the days or your fitness: past weeks stay, and the plan goes on in the same week. **Replace plan** starts another one. In the calendar you can move a ride to another day.
- **Runs and swims** can be in a plan too, with their own days. A triathlon asks for them. They are checked off by hand, or on their own when they arrive from Intervals.icu or COROS. **Choose recording** links one that Aero didn't find. See [Runs and swims in a plan](docs/multisport.md).
- **Send to Intervals.icu** on the Plan page puts the coming workouts in the calendar there, and from there on a watch or a bike computer, with their steps, watts and paces. See [The plan on a watch](docs/plan-on-a-watch.md).
- Your saved FTP stays in effect until you choose a new value. You can enter FTP, accept an Intervals.icu suggestion, or use the result of a ramp test. New plans have a ramp test in some easy weeks, 4 to 6 weeks apart; **Plan** has a switch for it. Press **Done** when you can't go on, and the rest of the ride is easy. When your hard rides show that your FTP is too low or too high, Today asks whether to change it by 4%. VO₂ max rides and shorter efforts that you finish never count as too hard for it, because they are meant to take everything. After a change, the coming rides of your plan follow. When a test comes out a little lower than your FTP but your hard rides go well, Aero suggests keeping your FTP.
- **After a ride**, the plan is drawn with your power, heart rate and cadence on top, as during the ride, and one sentence says how it went. Click a ride in **Calendar → Rides**, or tap it in your phone's profile, to also see each interval: planned power, ridden power and heart rate. Point at an interval in the chart, or tap it, for its average power, heart rate and cadence. That also works during the ride. An interval counts as held at 95% of its power or more. Intervals under a minute are only counted.
- **Progress** shows your fitness, form and training load, how your time splits into easy, moderate and hard, the time in each power or heart rate zone, your power curve, your FTP, your levels and your heart rate at the same easy power, over 3 months, a year or all your rides. Who runs or swims also sees the distance of each week, and a runner the race times to expect. With Intervals.icu, fitness and load also count what other apps recorded, back to the first activity. On the phone it is in your profile. Heart rate needs a sensor and three easy rides in four weeks. It counts rides that you recorded with Aero, and rides from Intervals.icu that count for your plan, though not their heart rate.
- **Profile and settings** lets you turn off the second Plex screen and open the rides folder. Aero saves dated files under `Documents/Aero Rides` or `~/Aero Rides` when Documents is missing and on a Mac.
- **Space game** is optional and off at first. Today offers it after the first workout, and **Profile and settings → Ride** turns it on or off at any time. A short guide explains it. Your training then builds a spaceship and flies it to Alpha Centauri and on to stars that you choose. Rides, runs and swims all count, also those that another app recorded. There are four ships. Each one is good at something else, and changes its shape along two paths the longer you fly it. On the way you build outposts, which every workout powers and which make cargo around the clock, also on rest days. Your training also builds projects that you choose, like a telescope on the Moon. Each star is a new start with a colony of its own on its own kind of world, and some upgrades and crew finds let you choose between two ways. Training also earns paint for it and a patch for every month, and the flight report puts a year on one picture to share. Turn it off, and only the game is gone. See [The space game](docs/space-game.md).
- The Xbox left stick follows the D-pad. In **Library** and **Calendar**, up and down move by row, A opens a ride or a day, and B goes back. For Zwift Ride or Play, select **Add a sensor** in Devices, then **Connect both Zwift controllers**. For trainers advertising multiple cadence channels, Aero can use crank readings when the indoor bike channel reports zero.

- Aero looks for a missing sensor for up to 20 minutes. After that, scan again or select **Retry** to bring it back. Disconnect a sensor to forget it. During a ride, a four-second timeout applies to live readings and control messages. After signal loss, press **Play** to resume. A late message cannot restart resistance.
- An interrupted ride reopens paused at its recorded FTP. You can also save the recorded portion without reconnecting the trainer.
- **Profile and settings → Screens and Plex** can swap the workout and Plex screens. When a screen disconnects, Aero returns controls to the workout and exits dual fullscreen. It remembers named screens when the operating system assigns a new ID.
- Length, level and training load (TSS) filters start at **Any**. They open from the buttons beside the search field, and each button shows what is set. A level is how hard a workout is within its zone, from 1 to 10. The filter also lists rides one level up and down. The Library goes from the lowest level to the highest, and a search has its best matches first. **Sort by** changes the order. Try “45 min threshold or longer Sweet Spot” or “endurance without sprints or VO2”. Use quotes to find a workout by name. Local matches appear immediately. You can apply a remote coach's suggested filters when they arrive.

## Install

Get the newest version from Releases.

- **Windows** — Open `Aero-Setup-x64.exe`. It installs for your user account and needs no administrator. It isn't signed, so SmartScreen may warn you: select **More info → Run anyway**.
- **Mac** — For macOS 12 or newer. Open `Aero-Mac-arm64.dmg` on a Mac with an Apple chip (M1 or newer), or `Aero-Mac-x64.dmg` on one with an Intel chip. **About This Mac** in the Apple menu says which you have. Drag Aero into **Applications** and open it there. Apple hasn't checked it, so macOS refuses the first time: select **Done**, then **Open Anyway** in **System Settings → Privacy & Security**. Allow Bluetooth when Aero asks.
- **Ubuntu, Debian, Mint** — Install `Aero-Linux-x64.deb` with your app center, or with `sudo apt install ./Aero-Linux-x64.deb`. ANT+ access is included.
- **Other Linux** — Extract `Aero-Linux-x64.tar.gz` and run `./install-linux.sh` for your user account.
- **Android** — Get `Aero-Android.apk` from [Aero's releases](https://github.com/VirgilOvid/Aero-Build/releases). Open it on the phone or tablet, and let your browser or file app install it when Android asks. Get each new version the same way. It installs over the old one, and your rides stay.
- **Without installing** — Extract `Aero-Windows-x64.zip` or the tarball into a writable folder and start Aero there. On Windows, **Update** installs the new version there. On other systems, such a copy doesn't update.

On a computer, installed copies download a new version by themselves, never during a ride, and install it when Aero closes. **Restart to update** in the side menu installs it at once. The `.deb` waits for that, because Linux asks for your password. To update by hand, turn off **Profile and settings → About → Update automatically**. Test builds only come by themselves to a computer that already has one. A Mac may ask again whether Aero may use Bluetooth and your saved keys. Your rides, plan and profile stay, also when you remove Aero.

- **Linux ANT+ access without the `.deb`** — If the USB stick is detected but access is denied, run these commands from the extracted Linux directory, then unplug and reconnect the stick. Only the active local desktop user gets access.

```sh
sudo install -m 0644 70-aero-ant.rules /etc/udev/rules.d/70-aero-ant.rules
sudo udevadm control --reload-rules
```

A Mac needs no driver for ANT+. Windows ANT+ requires a compatible USB driver such as WinUSB. Check that other ANT applications are closed. Aero detects Dynastream USB2 and USB-m receivers.

## First ride

1. Open **Profile and settings**, choose units and enter your FTP and personal settings or review suggestions from Intervals.icu. Review the FTP and peak target before starting.
2. In **Devices**, wake the equipment, then select **Add a sensor**. For resistance control, assign an FTMS or FE-C device as Trainer. Use Power meter for a separate meter, even if you want only its cadence. Select Heart rate for your strap. A trainer may broadcast several profiles under one number. Avoid using the trainer's duplicate power channel as an independent meter.
3. Under **Choose sources**, set the sources for power, cadence, speed and heart rate. Explicit choices leave a gap if a sensor drops. Automatic cadence prefers a separate cadence or combined sensor, then the power meter, then the trainer. The wheel circumference is in millimetres.
4. Select a workout. By default the screen opens paused. Start pedaling, check the live values and press Play. Missing data appears as a dash. Hold End to finish, compare the ride with its plan, say how hard it was and save. **Calendar → Rides** offers FIT and TCX export and individual Intervals.icu uploads. Failed uploads can be retried.
5. Press **Q** for **Quick settings** to inspect connections, and pause there to change them. Resume is explicit. A missing required sensor signal stops the workout. On a hardware disconnect Aero cannot guarantee that the trainer released resistance. Stop pedaling if resistance behaves unexpectedly.

Aero saves a recovery checkpoint after the first recorded second, every ten recorded seconds and on pause. After an interruption, use **Resume paused** or **Save ride**. A completed checkpoint only offers saving or discarding. A sudden shutdown may lose the seconds since the last checkpoint.

![Workout HUD showing interval time, target, power, pulse and cadence with simulated inputs](docs/ride.png)

The screenshots use a test profile and simulated sensor readings.

| Mode | Behavior |
| --- | --- |
| ERG | The trainer controls interval power. Record either trainer or meter watts. |
| PowerMatch | Requires both power streams. Records meter watts and gradually offsets the trainer target. |
| Free ride | Sends no trainer commands. Choose **Power meter** as the power source to record a separate pedal, crank, spider or hub meter. Choose cadence only or speed only if you have no meter. Power, IF and TSS are unavailable for those rides. |
| Grade or Resistance | Requests a fixed setting on a compatible trainer. The workout still displays interval targets. |

Bluetooth uses standard FTMS, Cycling Power, Speed and Cadence, and Heart Rate services. ANT+ uses FE-C and sensor profiles. Compatibility depends on device capabilities and firmware. For older proprietary Bluetooth trainers, try FE-C. Avoid running two simultaneous resistance controllers.

## Displays and controls

For the TV interface, install Plex HTPC for Windows in its default location or run the optional `./install-plex-htpc.sh` on Linux x64. Linux needs X11 or XWayland. On a Mac, Aero uses Plex Web. Aero manages its own Plex HTPC process. Link it on first use. Automatic prefers HTPC when available. To change players, close Plex and choose Plex Web or Plex HTPC in **Profile and settings → Screens and Plex**. The web controls below differ from HTPC, where the D-pad navigates, A selects, B returns and X toggles playback.

Extend the desktop, choose each screen in **Screens and Plex** and open Plex. Sign in directly in the isolated Plex window. Start a title there. Plex playback depends on available codecs and server transcoding. Aero supports placement on Hyprland and Sway. Other Wayland compositors may require manual placement. For unnamed displays, Aero can restore a changed ID when the size and scale uniquely identify the screen. After reconnecting identical displays, check the assignments.

| Input | Workout | Plex |
| --- | --- | --- |
| Shift + Tab or LB + RB | Switch to media | Switch to workout |
| Space or A | Play or pause | Play or pause |
| Up / down | Workout intensity by 5% | Adjust volume |
| Keyboard left / right | One more minute / skip the interval | Seek 15 seconds |
| P or Menu | Pause workout | Pause workout |
| Q or View | Quick settings | Quick settings |

While you pedal, one press of Space, A, P or Menu only asks. Press it again within 4 seconds to pause. When you don't pedal, one press pauses. The **Pause** button on the screen always pauses at once. While a ride is paused, **Paused** covers the numbers.

**+1 min** makes the current interval a minute longer. In the cool-down, it adds a minute of the interval before it, at 75% of FTP at most, and then the cool-down goes on.

**+1 interval** repeats the current interval, with a rest before it. In a rest it repeats the one just done, and in the warm-up and the cool-down the last one. Rides without intervals don't show it.

**Workout intensity** goes from 50 to 150% in steps of 1%. Hold **−** or **+** to go on.

On Windows and Linux, Aero has no title bar. Its own buttons at the top right minimize the window, switch between full screen and a smaller window, and close Aero. Drag the top of a page to move the window.

Pair Xbox in the OS or plug in via USB. Connect each Zwift Play half in Aero over Bluetooth. Both bumper inputs form the default switch. Configure buttons and keyboard shortcuts in **Profile and settings → Controls**. The ride continues while media has control.

The **Open Plex** switch on Today opens the player with every ride. While Plex is open, a button shows **Workout Control** or **Plex Control**. Press it to switch destinations. If you turn off **Use a second screen for Plex**, neither is shown.

With Aero in control, press **View** to open Profile and settings before a workout. During a workout, View opens Quick settings, and the ride goes on. Use **LB** and **RB** individually to change pages or tabs, **D-pad up/down** to move, **left/right** to adjust values and **A** to select or toggle. **B** closes an open menu first, then returns to the sidebar or closes Quick settings. Menu navigation stays consistent when you remap ride controls. Typing text and recording keyboard shortcuts still use the keyboard.

## Library and providers

- Aero has its own catalog of 256 workouts, each with one goal, from level 1 to 10, with a range of lengths for each family. They are named after things in space: recovery rides after dwarf planets, endurance after probes, tempo after planets and moons, sweet spot after stars, threshold after constellations, VO₂ max after galaxies and nebulae, anaerobic after comets, and sprints after meteor showers. **Profile and settings → Ride → Workout catalog** changes to the large catalog with the free Domestique library, about 3,500 workouts. Plans, favorites and past rides keep their workouts either way. Both catalogs come with Aero, so nothing is downloaded. Local ZWO, MRC and ERG imports stay separate. ERG watts convert to relative intensity using your FTP at import. Unsupported or unstructured workouts are skipped. Schedule rides in the calendar and compare plans with recorded rides and imported activity summaries.
- The setup on first start asks for your sport first, and then only for what that sport needs: weight and FTP or experience for the bike, a race time for running if you have one. Without an FTP, Aero guesses low from your weight and experience, and reminds you on Today until you do the ramp test, which replaces the guess. Intervals.icu can fill in the numbers. The setup ends with a training plan, if you want one. The AI coach and everything else is under **Profile and settings → Connections**. What you turn off there stays out of every screen, and turning it on again brings back the keys you had.
- Before each ride Aero asks how you feel. If you're tired you can ride the same workout at 90 or 80 percent, take an easy ride and move the hard one to a better day of the same week, or go on as planned. Today offers the same when your recent load is high, or when Intervals.icu shows short sleep, a low heart rate variability or a high resting heart rate. These are compared with your own normal of the last 60 days. The answer is saved with the ride.
- You have a level for each kind of ride: endurance, tempo, sweet spot, threshold, VO₂ max, anaerobic and sprint. It's on the same scale as the workouts, so a rider with threshold level 5 can finish threshold workouts of level 5. After a ride at or above it, your level goes up to what you rode, one level at most. An easier ride leaves it alone. When a ride was too hard, your level drops by half of what was missing. After a ride that you cut short, Aero asks why. Only the cool-down may be missing. It asks **Why did you struggle?** when at least a tenth of the hard part was turned down, when you paused a hard interval for more than 30 seconds, or when you didn't hold the power. A key hit by accident, an easier warm-up or rest, and a ride that you began at 90 or 80 percent don't count. **Too hard** lowers the level, can suggest a lower FTP, and suggests an easy ride for the next two days. **I didn’t struggle** takes the mark off the ride, and nothing counts against you. Without an answer, only power that you didn't hold or an effort of **Very hard** or **All out** counts as too hard. A tired day or another reason never lowers a level.
- Your plan follows your levels. When its rides no longer fit, Today asks whether to make the coming rides of that kind easier or harder, and shows each one. They keep their day and length. Aero asks before it changes anything, and asks again only after your next ride of that kind.

- **Plan → Pause plan** is for a vacation, an illness or an injury. After a week or more, a plan without an event waits and ends that much later. With an event, the dates stay and the rides are skipped. The first rides back are easy and as long as before. You can change or remove a pause, and **Resume plan** ends it early. After a week without a ride that you didn't enter, Today asks whether to ease back in. Missing a ride or two changes nothing. After the first week off, your levels go down slowly until you ride again.
- The AI coach is optional and works with Gemini, OpenAI, Anthropic, Ollama and compatible endpoints. Tell it how you feel in your own words before a ride, and Aero suggests a workout. Without a model ID, Aero picks a small model from your account. **Test the connection** shows the response time or a provider error. A note about chest pain, dizziness, an illness, an injury or anything like it gets no workout. Aero says to rest or to see a doctor, and offers rides again once the note says something else. It knows the common English words itself and doesn't send such a note to the AI. For other words and languages it relies on the AI, so it can miss a warning: when in doubt, don't ride. Remote providers receive everything else that you write there. Local matching handles fallback and selects workouts.
- Enter your personal Intervals.icu API key and select **Connect**. Leave **Update my profile** on to import your name, weight, max HR and resting HR along with wellness and recent activity summaries. You can also use **Import from Intervals.icu** under **Profile**. Aero checks VirtualRide before Ride and prefers indoor FTP within each sport. Missing or invalid values leave local settings intact. Today's wellness can fill missing weight and resting HR. Opening a workout cancels an unfinished refresh.
- **COROS** can be connected on its own, under **Profile and settings → Connections**. Aero then loads the finished workouts of the watch from the last 90 days and every new one: runs, rides, swims and more. They count for the plan, the fitness and the game. See [The connection to COROS](docs/coros.md).
- A ride from Intervals.icu or COROS can be the planned ride of its day. Aero looks for the planned intervals anywhere in the ride, or compares time and TSS for an easy one. When it fits, the day is done and your level can rise, but never fall. Without a power meter, only time and TSS count and your level stays. If Aero is wrong, **Count as …** in Calendar takes another ride, and **Don’t count** in the ride's menu undoes it. Aero looks back four weeks. E-bike rides don't count, and Strava doesn't let Intervals.icu pass on the details of its rides.
- With Intervals.icu connected, **Calendar** shows the activities of the shown month or week by type, with their number, time and distance: indoor and outdoor rides, runs, swims, walks and more. A ride that both Aero and Intervals.icu have counts once. The phone shows this for the month. Aero loads everything back to the first activity, and it is part of the account, so every device has it. **Years** has the hours of each month, and a click on one opens it. Miles or kilometers follow **Units**. Strava only shares the day of its activities with Intervals.icu, so connect the watch or bike computer to Intervals.icu directly.
- A day with an outdoor activity shows its route on a map. The map comes from [OpenStreetMap](https://www.openstreetmap.org/copyright), whose server sees the area on the map and the internet address, but no name, route or activity. Aero asks for it only when the day is open.
- When an Intervals.icu key is configured, saving a ride also uploads it by default. Turn off **Upload my rides** to keep rides local. Use Calendar to upload past rides or retry failed uploads. Keys are kept in encrypted OS storage. The old browser profile is separate.
- An **Aero account** is optional. It keeps your rides, plan, profile and custom workouts the same on every phone and computer, and Intervals.icu is connected once for all of them. Sign in at the first start or in **Profile and settings → Account and sync**. The account keeps the Intervals.icu key encrypted. Keys for the AI coach and paired devices never leave the computer. A new account needs an agreement to the [terms](server/pages/terms.md) and the [privacy policy](server/pages/privacy.md). See [Account sync](docs/account-sync.md).
- **Several riders** can share a computer. **Profile and settings → Riders → Add rider** gives each of them their own account, rides, plan, settings and heart rate belt. With two or more, Aero asks who is riding at every start. The trainer, other sensors, screens and controls are shared.
- **Phone sync**, in the same place, copies rides and custom workouts to and from [Aero for Android](mobile/README.md) over your home network. A ride or workout that you delete on one side goes from the other at the next sync. It is off by default. **Pair a phone** shows an address and a code that works once, for five minutes. If the phone can't connect, allow TCP port 18733 in the computer's firewall.
- Rides and recovery checkpoints live under `~/.aero` (Windows user home on Windows). Plans and preferences are in the local Electron profile. Each further rider has a folder under `riders` in both places, and FIT files in `Aero Rides/<name>`. **Profile and settings → About → Diagnostics** lets you disable, clear or export rotating event logs. The log is never sent by itself. Review the export before sharing it. It contains timestamps, control actions, connection state and error codes. The logger excludes raw readings, notes, device names, addresses, media titles and credentials. [Error reports](docs/error-reports.md) are something else: they only go out after a yes.

## Development

Use Node 22.12+ and Python 3.12–3.14 with a virtual environment named `.venv` in the project root. Activate it before the following commands. Linux and Mac use SDL3 for gamepads. Windows uses XInput.

```sh
python -m pip install -r requirements.txt pyinstaller==6.22.3
npm ci
npm run build
npm test
python -m unittest discover -s tests
npm start
```

On GitHub, each pull request only has the tests that its change needs:

| Change | Checks |
| --- | --- |
| Any | Types, unit tests and Python tests on Linux |
| Packaging or dependencies | The Linux packages and their installer too |
| The phone's own parts: `android/`, `mobile/` | The Android app and its tests on an emulator too |
| The game: `space/` | `npm run test:long`, which plays it for years, too |
| The account server | Its own tests too |
| The notes of a new version | All of them, on Linux, Windows, Macs and Android |

A new push ends the checks of the one before.

### Installers and releases

`python package_app.py`, then `npm run installer`, makes the installer for the system it runs on in `release/`. `node tests/installer.mjs` installs it, updates it from inside Aero and removes it, so run it only on a disposable computer. On an Intel Mac, `python package_app.py --apple-chip`, then `npm run installer -- arm64`, makes the files for a Mac with an Apple chip.

**Merging `release-notes/<version>.md` for the version in `package.json` into `main` releases it.** GitHub builds and tests all systems, sets the tag and publishes the files with those notes. It leaves out the tests that passed before the merge, if the merged branch had exactly the same code. So merge `main` into the branch first, and wait for its checks. The checks of a pull request say when merging it does that. If something fails, nothing goes out: select **Re-run failed jobs**, or merge a fix. The version is best raised right after the last release, without its notes, because a test build only gets the releases from its own version on.

A tag such as `v0.4.12-build.2` makes a draft instead, for example for a test build. When GitHub has no Mac free, the draft starts without those files. **Re-run failed jobs** adds them. Aero offers the update once you publish the draft. With **Set as a pre-release** it's a test build, which computers only get by themselves if they already have one.

Only files built for a release know which one they are, so don't attach files of another build. Each repository's builds look for updates in that same repository.

### Desktop checks

Run `npm run test:desktop` on a disposable desktop. The test uses a temporary profile, a local media fixture, simulated sensors and provider responses. The separate HTPC test needs a Linux installation of Plex HTPC and uses an unlinked profile. It tests key routing and window placement at the linking screen. Playback with a signed-in account and actual controllers needs separate testing.

With Sway and XWayland installed, run the following from a Linux desktop. The wrapper creates two private virtual displays. Only these test displays are disconnected and reconnected.

```sh
tests/with-displays.sh npm run test:desktop
tests/with-displays.sh env AERO_PLATFORM=wayland npm run test:htpc
tests/with-displays.sh env AERO_PLATFORM=x11 npm run test:htpc
PYTHONPATH=. python tests/soak.py
```

The optional last check takes just over 20 minutes. It uses simulated trainer links with a real clock and never scans hardware. Check a physical trainer, sensors, USB reconnection and release behavior separately before relying on a new hardware combination.

### Build a release

Run `python package_app.py` on the target platform after the frontend build. The unpacked app and its archive go under `release/v<version>/`. Run `python tests/packaged_service.py` to verify the packaged service without hardware. Set `AERO_EXECUTABLE` to the absolute path of the packaged Aero binary to repeat the desktop tests against it.

From a clean Git checkout, `python share.py` exports the committed source as `Aero-source.zip` and writes `SHA256SUMS` for the release files present. On Linux, run `sha256sum -c SHA256SUMS` in the release directory. GitHub Actions checks Linux by default. A manual workflow run can include Windows and Mac. GitHub's Macs also run the desktop test, but they have no Bluetooth and one screen. Personal data, local setup notes and generated builds stay outside the source archive.

See [design and protocol notes](RESEARCH.md) for how the workout calculations and integrations work.
