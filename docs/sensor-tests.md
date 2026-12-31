# Aero 0.4.10 sensor and trainer checks

Use **Library → More → Source → Trainer tests**. Start with Trainer Check 15. The 30 and 45 minute versions extend the same first 13 minutes. Each has a two-minute cooldown. These are repeatable equipment checks, with no all-out sprints or FTP recalculation. The files in [workouts](../workouts) are for importing elsewhere. Aero already includes them.

| Workout | Additional work | Peak | Estimated IF | Estimated TSS |
|---|---|---:|---:|---:|
| [15 minutes](../workouts/TEST-ERG-0015.zwo) | Four-minute warmup, 75% baseline, three 30s steps at 105% with 30s at 55%, then 82% hold and recovery | 105% | 0.71 | 13 |
| [30 minutes](../workouts/TEST-ERG-0030.zwo) | Two 3 min holds at 85% with 90s recovery, three 15s steps at 110% with 45s recovery, 3 min at 70% | 110% | 0.73 | 27 |
| [45 minutes](../workouts/TEST-ERG-0045.zwo) | Six minutes at 78% with 80/90/80 rpm cues, 2 min recovery, four 45s changes from 92% to 62%, easy reset | 110% | 0.74 | 41 |

Percentages are relative to rider FTP. Stay seated at a comfortable cadence, use one gear and avoid surging into each change. The 85 rpm cue is a reference. Reduce intensity or stop if needed and note any changes. Run the comparisons on separate occasions if fatigue would distort them.

## Comparing crank, pedal and trainer power

Assign the trainer to Trainer, the crank to Power meter A and the pedals to Power meter B. Check both names before each test, especially after connecting in a different order. Each active second records the latest readings and power sample ages. Connect each physical meter once, even if the same device appears over both Bluetooth and ANT+. Use separate slots for separate meters.

For the baseline, choose ERG and trainer power. For a second pass, keep ERG and choose the crank for power. This changes the main recording, while the same workout targets still go directly to the trainer. For feedback, select the intended meter and choose **Use PowerMatch**. Keep cadence pinned. Start with **Balanced**. The display average resets after a pause or target change.

### Comparing PowerMatch responses

| Response | Initial settling | Long window | Minimum time between corrections | Largest step |
|---|---:|---:|---:|---:|
| Smooth | 7 s | 25 s | 5 s | 1 W |
| Balanced | 5 s | 20 s | 4 s | 2 W |
| Responsive | 4 s | 15 s | 3 s | 3 W |

These are experimental settings. Corrections are limited to the smaller of 20 W and 8% of target rounded to whole watts. Sustained, consistent differences can qualify after four or five fresh observations following settling. Smaller differences need longer confirmation. Rapid cadence changes, stale readings and disagreement delay learning. The KICKR still controls its brake. Only the selected power meter participates in feedback.

For an independent comparison, record the same external meter on a head unit in recording-only mode. Use Wahoo native ERG, Aero standard ERG, Aero PowerMatch Balanced and, if available, TrainerRoad PowerMatch. Use one controller at a time. Match targets, gear, cadence, warmup and calibration. Disable Wahoo ERG power smoothing for the comparison and record the setting. Repeat a hold on the small chainring and a middle rear cog as a separate gearing test. Note surging and perceived effort before looking at the graphs.

### Checking a carried correction

Use Balanced first. Let a steady effort establish a difference between the trainer and selected meter. On a target change Aero scales the last **applied** correction to the new target. For example, a 200 W target corrected to 208 W gives a 4% correction, so a 300 W target starts at 312 W. The table's step and timing limits apply to subsequent adjustments. Short changes do not repeatedly round the stored ratio.

One effort can't show whether that difference is 4% or a fixed 8 W, and a fixed difference is overcorrected when the target rises. Once Aero has verified the difference at two targets, it fits a line through them and starts the next target from that line. The fit prefers a proportional difference until the targets are tens of watts apart. Each effort counts for less as it ages and drops out after five minutes, because the difference also drifts as a trainer warms up. The correction limits stay the same.

To check the split, hold 150 W and 250 W for two minutes each, then step to 120 W. A fixed 10 W difference should start that step near 128 W. A 4% difference should start it near 125 W.

Check the first command of each 30-second interval in Sensor CSV. Compare changes in recorded watts against an independent meter recording and perceived surging. Test a brief coast and a pause separately. Pause must release the trainer. Start again with Play and check the carried command. Device identity, meter slot, ride, control mode or response changes clear the correction. A pause or coast longer than 120 seconds expires it. A failure during control or release also clears it. Reconnecting the same device during a short normal pause retains it. A reconnect never starts the ride.

For a reproducible offline comparison, run the simulator in the source checkout with trusted Git references only.

```sh
python tests/powermatch_sim.py --ref 218c6a1 --ref d826aa0 --bias proportional --workout trainer-check-15 --seeds 12 --aligned
```

The first reference is the local 0.4.9 snapshot, the second is DBYoder’s PowerMatch commit. Omit unavailable references. The simulator runs the selected PowerMatch classes. With `--aligned`, compatible versions also use the checkout's timestamped power buffers. Older versions receive the latest readings. Without this flag all controllers receive the latest readings. The main score weights each step's absolute average bias by time after the first six seconds. The 10 s score averages absolute deviations of complete rolling windows after those six seconds. A dash means the step was too short. The worst score is the largest step bias in the main score. All use modeled crank power at the meter's scale. Command counts exclude workout target changes. The simulator tests the effect of a pause on controller memory without simulating a physical stop and restart. Choose a response with `--profile`.

#### Fixed and proportional differences

These are simulated results for the fit above against 0.4.10. They cover 5x5 with and without a pause, 30/30, Trainer Check 15, a progressive build and sprints, with all three responses. Each row averages 216 paired rides, from 12 sets of noise that were not used to choose the settings. Ranges are 95% confidence intervals across those sets. To compare the two yourself, run:

```sh
python tests/powermatch_sim.py --ref adb4c60 --bias additive --bias gears --profile smooth --seeds 12 --aligned
```

| Simulated difference | Step bias, W | Change, W | Worst step, W | Corrections per minute |
|---|---:|---:|---:|---:|
| None | 1.11 → 1.08 | −0.02 ± 0.02 | 4.1 → 3.9 | 0.05 → 0.04 |
| Proportional, about 3.5% | 1.23 → 1.19 | −0.04 ± 0.06 | 4.3 → 4.1 | 0.20 → 0.18 |
| Trainer 10 W high | 2.17 → 1.51 | −0.66 ± 0.09 | 7.4 → 5.5 | 0.99 → 0.48 |
| Trainer 10 W low | 2.31 → 1.60 | −0.71 ± 0.06 | 7.5 → 5.7 | 0.96 → 0.48 |
| 2% and 4 W together | 1.51 → 1.33 | −0.19 ± 0.05 | 5.5 → 4.5 | 0.35 → 0.26 |
| 5% and 12 W in opposite directions | 2.60 → 1.57 | −1.03 ± 0.08 | 9.9 → 6.4 | 1.12 → 0.51 |
| 10 W more at the start, fading | 1.35 → 1.30 | −0.05 ± 0.05 | 4.5 → 4.2 | 0.36 → 0.34 |
| 10 W less at the start, fading | 1.42 → 1.32 | −0.11 ± 0.06 | 4.9 → 4.6 | 0.43 → 0.41 |
| Slow random drift, 3 W | 1.48 → 1.40 | −0.07 ± 0.06 | 5.8 → 5.3 | 1.05 → 1.04 |
| New random offset every step, 3 W | 1.97 → 1.89 | −0.08 ± 0.10 | 6.9 → 6.1 | 0.82 → 0.79 |
| 12%, beyond the limit | 6.78 → 6.78 | 0.00 | 14.0 → 14.0 | 0.23 → 0.23 |

The step bias of 2 of these 2,376 rides rose by more than 1 W, both with a new offset every step. It fell by more than 1 W in 170. The long steady ride and the ramp gave the same commands as before, because neither holds two targets long enough within five minutes.

A weaker preference for a proportional difference corrected a fixed offset slightly better, but with a new offset every step it sent more corrections. Remembering efforts for longer did the same while a trainer warmed up. The settings favor fewer corrections. When the offset changes on every step there is little to learn, so the fit hardly helps or hurts.

#### Why a new ride starts without a correction

Saving the correction for the next ride was simulated and left out. The rider starts at 150 W with Balanced. The table shows how far the command is from the right one on average over 12 rides.

| Saved correction | Actual difference now | First minute, starting fresh | First minute, starting from the saved value |
|---|---|---:|---:|
| 4% | 4% | 3.2 W | 0.0 W |
| 4% | 4%, give or take 1% | 2.9 W | 1.2 W |
| 4% | 4%, give or take 3% | 2.3 W | 1.9 W |
| 2% | 2%, give or take 2% | 1.2 W | 1.6 W |
| 4% | None, after a calibration | 0.0 W | 3.1 W |
| 4% | 4% the other way | 2.9 W | 6.2 W |
| 8% | 8% the other way | 6.2 W | 14.4 W |

The gain ends within the first minute of a warm-up, because Aero learns a 4% difference in about 25 seconds. In the last row the ride starts 24 W off target instead of 12 W, and takes 61 seconds to recover instead of 37. With Smooth it takes 140 seconds instead of 75. A correction saved from a warm trainer can also be wrong for a cold one. Starting from half the saved value reduces both the gain and the harm. Using it only to confirm the first readings is safe, but saves about four seconds.

To test this on real hardware, compare the first and last PowerMatch corrections in Sensor CSV over ten or more rides with the same equipment. It would be worth another look if the difference stays within 1% from ride to ride and is 4% or more.

### Reading the exports

**ERG report CSV** groups consecutive active seconds by target, mode, response, primary source and ride segment. Settling ends on the fifth consecutive second within ±5% of target. A blank means that criterion was never met. Power averages, percentages and mean absolute errors exclude the first six seconds. Each 3, 5 or 10 second rolling average uses a complete window inside the remaining hold. Short or incomplete windows are blank. Correction counts exclude changes of target. Timing gaps compare the ages of the latest trainer and selected meter readings. Cadence jumps count changes above 8 rpm in the selected cadence stream. Compare the same meter across runs.

For new recordings, **Sensor CSV** includes power notifications as pairs of milliseconds relative to the frame end and watts. The frame runs between successive control requests. Each notification represents the preceding interval, with the last reading held briefly to the frame boundary. If a complete mean is unavailable, primary watts fall back to the latest live reading. The feedback columns describe the aligned pair for the applied command, ending at the older of the two arrivals. Arrival time cannot reveal a sensor's internal delay. Device names and measurements in these files are private.

Use **Sensor CSV** from ride history. Compare the same seconds across all meters. The primary source keys power, powerB and powerC correspond to A, B and C. Empty readings mean unavailable. Check the age columns before interpreting repeated values. Examine the first six seconds after each change separately from the steady effort. The trainer command is in watts for ERG and PowerMatch. Other modes use the selected level or leave it blank. Older rides only contain the channels originally saved.

The [Wahoo ERG smoothing setting](https://support.wahoofitness.com/hc/en-us/articles/28408412793490-Trainer-control-modes-for-KICKR-CORE-SNAP-or-BIKE-in-the-Wahoo-app) affects reported power. For an independent comparison, record the setting and try a baseline with smoothing disabled. The trainer’s own reported power cannot by itself establish that the rider held the target.

## Pairing and replacement

1. Wake the crank, trainer and strap. Select **Add a sensor** in **Devices**. Connect the trainer, power meter and heart rate roles. Select the meter for cadence. Confirm the source names and live readings. An explicit source should leave a gap if it disappears. Only Automatic is allowed to change providers.
2. Repeat with a head unit recording by ANT+ and no second resistance controller. [4iiii pairing guidance](https://4iiii.zendesk.com/hc/en-us/articles/5230176563348-TROUBLESHOOTING-I-am-having-trouble-connecting-pairing-my-power-meter-through-ANT-or-Bluetooth) identifies a single Bluetooth client limit. Its [PRECISION 3+ guide](https://4iiii.com/blog/precision-3-plus-complete-guide/) describes multi-receiver ANT+. Check the strap model separately. [Bleak](https://bleak.readthedocs.io/en/latest/api/client.html) notes that concurrent scanning and radio capacity vary by adapter.
3. Open Quick settings with Q or View. Check that the ride goes on and the sensors can't be changed. Press Pause there, and check that the timer stops and trainer control releases. Scan, replace the strap and confirm a fresh reading. Try an unavailable BLE replacement and confirm the previous working assignment remains. Stay paused until Play. Check that removing required power pauses control and reconnecting does not restart it.
4. Repeat with BLE trainer and ANT+ sensors. Compare with BLE-only. Record adapter model, OS, firmware, link type, role, wake order, time to first data and failures. Avoid real identifiers in shared bug reports.

The role selectors draw on [Zwift’s separate device roles](https://support.zwift.com/en_us/connecting-your-devices-for-cycling-HJIFDrw5S), [TrainerDay’s per-reading assignments](https://home.trainerday.com/help/connect-your-trainer/choose-device-for-each-data) and [Wahoo SYSTM’s cadence selection](https://support.wahoofitness.com/hc/en-us/articles/4402702687378-Connecting-Bluetooth-Sensors). [TrainerRoad’s device details](https://support.trainerroad.com/hc/trainerroad-support/articles/360023678392-how-to-pair-your-devices) informed the separation of device connections from measurement choices.

## Compare resistance modes

Use the same Trainer Check variant, FTP, intensity, chainring, rear cog, bike, meter zero procedure, trainer warmup and reporting settings for all runs. Record firmware and any ERG smoothing. Keep both watt streams connected. Hold cadence source constant at the meter.

| Run | Control | Recorded watts | Question |
|---|---|---|---|
| A | KICKR ERG | Trainer | How quickly does the baseline settle? |
| B | KICKR ERG | Meter | How different is the recorded signal with unchanged control? |
| C | PowerMatch | Meter | Do sustained errors improve without oscillating commands? |

Repeat in reverse order to check for order effects. Compare identical windows. Keep the raw series. For each transition, inspect peak overshoot, undershoot and time to stay within 5% for five consecutive seconds. Record failures to settle. For a separate sensitivity check, skip the first 15 seconds of each hold instead of the six used by the ERG report. Calculate signed bias, mean absolute error, 95th percentile absolute error and command changes per minute. Count gaps, zeroes and cadence disruptions separately. Compare meter readings in B and C. Trainer reporting alone cannot establish resistance quality. Ask the rider to rate surging and perceived effort.

The common block adapts [GPLama’s mix of steady work and transitions](https://www.youtube.com/watch?v=6gTVnpM4Rec) and [DC Rainmaker’s repeated 30/30 test](https://www.trainerroad.com/forum/t/new-wahoo-kickr-trainer-v6-2022/75979/40). [DesFit’s KICKR Bike review](https://www.youtube.com/watch?v=TZsxdppuFUs) motivates a separate ride-feel assessment. The specific targets are Aero’s. [Wahoo’s ERG check](https://support.wahoofitness.com/hc/en-us/articles/37485013874450-ERG-Test-Troubleshooting) and a [systematic review of cycling power meter validation](https://pmc.ncbi.nlm.nih.gov/articles/PMC8749704/) support checking cadence, power range and repeatability. No laboratory reference was used.

## Engineering notes

- **Discovery** uses current advertisements and OS-connected devices. GATT setup and discovery are serialized while established sensor subscriptions remain independent. A Bluetooth scan repeats 6-second passes and adds to the list. A new scan clears it. A manual connection interrupts the pass that is running. A failed manual BLE connection can wait for a retry. Assignments are kept in `sensors.json` in Aero's data folder, and return at the next start. Disconnect removes one.
- **Control** keeps the trainer’s inner ERG loop. [TrainerRoad’s PowerMatch guidance](https://support.trainerroad.com/hc/trainerroad-support/articles/204631294-powermatch-using-power-meters-with-smart-trainers) describes the sensitivity tradeoff. Aero compares one second of data ending at the older of the two latest power notifications. It rejects repeated, stale or widely separated pairs and checks cadence and trainer stability. The response table above gives the settling times, correction steps and minimum spacing for each setting. These are provisional engineering bounds. Short steps can use a correction learned during an earlier hold. Test with and without trainer smoothing.
- **Local evidence** lives in the eighth element of each new recorded sample. It includes command, controller phase, mode, both power streams, ages and power/cadence roles. The sixth element is the planned target for the completed second. Earlier recordings include only the streams saved at the time. FIT and TCX retain the selected readings. Diagnostics omit raw measurements.
- **Workout family** uses permanent TEST-ERG identifiers, methodology revision 1, complete modules and exact second counts. Levels 2, 2.5 and 3 are provisional. Built-ins are excluded from plan selection, coach recommendations and progression changes. Regenerate ZWO with `node workouts/export.mjs`. Tests compare interval sequences, recovery, duration and importability.
- **Release gate for wider use** requires real BLE reconnection, verified cadence routing and repeated A/B/C ride comparisons. Simulated radio and controller tests cannot certify this hardware combination.
