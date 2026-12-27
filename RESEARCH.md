# Design and training rationale

Aero adapts the supplied Gemini v4 interface. The athlete sees a suggestion on launch, can inspect the entire workout at their FTP, and can ride or schedule it. The ride screen reserves the center for power, the left for timers and the right for pulse and cadence. The power chart keeps its watt labels and interval inspection in the library, coach, calendar, ride and log.

## Product decisions

| Reference | Decision in Aero |
| --- | --- |
| [TrainerRoad TrainNow](https://support.trainerroad.com/hc/trainerroad-support/articles/360057075531-trainnow-overview) | Start with duration, desired stimulus and recent training. Provide a backup and let the rider see all matches. |
| [Xert workout selection](https://www.baronbiosys.com/playing-workouts/) | Keep recommendations, manual selection and scheduling accessible. Riders can override the suggestion in the library. |
| [Wahoo SYSTM and 4DP](https://support.wahoofitness.com/hc/en-us/articles/4405243309330-IF-and-TSS-with-4DP) | Show IF and TSS beside the workout. Aero uses FTP alone. Short anaerobic targets may be a poor individual fit, so inspect peak watts before starting. |
| [TrainerDay library search](https://home.trainerday.com/help/workouts/search-workouts-mobile-app) | Combine search, zone, duration and stress filters with favorites. IF, origin and coach matches are additional filters. |

## How the numbers work

- [TrainingPeaks on normalized power](https://help.trainingpeaks.com/hc/en-us/articles/204071804-Normalized-Power) describes the 30-second averaging window and load calculation. Aero takes each full rolling 30-second average, averages their fourth powers and takes the fourth root. It uses mean power for very short recordings. IF equals this estimate divided by FTP. TSS equals 100 × hours × IF². One hour at FTP gives 100 TSS. Short intervals, stops and different platform processing can change the estimate.
- Planned stress uses the file’s time and power steps. Completed stress uses active one-second samples. Pauses and skipped sections add no samples. Duration filters round up to whole minutes. Ride recovery and the log use the stored FTP, falling back to the profile setting for older recordings without an FTP. TCX contains measured power and available heart rate and cadence, with zero placeholders for unmeasured distance and calories. FIT records timer stops and starts across pauses.
- Plans build the long ride up to the length that the rider set. A guide for [long triathlons](https://www.active.com/triathlon/articles/how-to-build-endurance-for-long-distance-triathlons) adds 7 to 10% a week with an easier week in between, and one for [centuries](https://www.trainingpeaks.com/blog/best-cycling-training-plans-for-centuries-and-grand-fondos/) has long rides of four to five hours at some point. Aero aims for about 10% weekly growth, rounded to quarter hours, and has easy weeks in between. It asks for 3 hours for gran fondos, marathon mountain biking and half distance triathlons and for 4 hours for full distance ones. These are coaching habits, not limits from studies.
- The planner uses experience and demonstrated progression levels to limit difficulty. Longer plans spread increases across more weeks.
- [Power zones](https://support.trainerroad.com/hc/trainerroad-support/articles/115005942786-understanding-power-zones) use recovery below 55%, endurance 55–75%, tempo 76–87%, sweet spot 88–94%, threshold 95–105%, VO₂ 106–120%, anaerobic 121–150% and sprint above 150% of FTP. The seven-color chart combines tempo and sweet spot in Z3. Search separates them. A short opener alone should rarely classify an entire ride.
- [Saw et al.](https://pubmed.ncbi.nlm.nih.gov/26423706/) support asking athletes how they feel. [Walsh et al.](https://pubmed.ncbi.nlm.nih.gov/33144349/) discuss individual sleep needs. Aero asks before each ride. A tired rider can lower the power or take an easier workout, and that ride doesn't lower a level or count toward a lower FTP. A tired answer, less than six hours of recorded sleep, estimated form of −15 or lower, or a ride in the last 36 hours at RPE ≥8 or IF ≥0.90 shifts suggestions to rest or active recovery. These are transparent product heuristics, without clinical or performance validation. HRV and resting heart rate are displayed for context. No personal baseline is assumed.
- Form is today's displayed CTL minus ATL from Intervals.icu, rounded from the source values. It can differ from a platform using yesterday’s load. Seven-day totals cover Aero recordings only. Sync is a manual snapshot. The coach does not construct a periodized plan or estimate injury risk.
- The coach answers a health warning with rest or a doctor, never with a ride. `health.mjs` looks for the words before the AI is asked, and the AI can add a warning but not take one back. Chest pain or pressure, dizziness, fainting, an irregular heartbeat and unusual shortness of breath are commonly given as reasons to stop and get help, so they need a doctor. A fever, another illness, an injury or pain needs rest. A plain cold is no warning, as in the [Mayo Clinic’s advice](https://www.mayoclinic.org/healthy-lifestyle/fitness/expert-answers/exercise/faq-20058494). This was checked against search excerpts, not the full pages, and nobody with medical training has reviewed the word list.
- The coach checks stated limits, readiness, load, reserve and demonstrated ability. The library stays available if nothing fits.
- Optional [Gemini](https://ai.google.dev/gemini-api/docs/get-started) extracts preferences from what the rider writes before a ride. Explicit local duration and zone matches take precedence. Selection, fatigue checks and ERG targets are computed locally. The model never issues trainer commands.

## How Aero changes a workout

The original library held the work constant and spent the remaining minutes at 55% or 65% of FTP. A separate path for files inserted a single easy block, sometimes before the last recovery. Both paths could leave the label and level unchanged when the duration tripled. A stored calendar entry can still use those steps. New variants start from a recipe and a time budget in seconds.

### Examples from the builder

| Family | Ride | Core | Recovery | Time at work | IF | TSS |
| --- | ---: | --- | --- | ---: | ---: | ---: |
| Sagitta | 60 min | 5 × 6 min at 100% | 2:30 | 30 min | 0.86 | 74 |
| Sagitta | 75 min | 6 × 6 min at 98% | 2:30 | 36 min | 0.84 | 88 |
| Sagitta | 90 min | 9 × 5 min at 96% | 2:15, with 5:00 after rep 5 | 45 min | 0.82 | 102 |
| Sagitta | 105 min | 10 × 5 min at 96% | 2:30, with 5:00 after rep 5 | 50 min | 0.82 | 117 |
| Milky Way | 75 min | 5 × 4 min at 107% | 4:30 | 20 min | 0.80 | 81 |

The 90-minute Sagitta allows 13:30 for the ramp and opener, 45 minutes of work, seven ordinary breaks, one set break, a 3:45 release and 7 minutes of cooling. The set break replaces an ordinary break. Rounding both halves of an odd count independently would add an effort. A longer workout can lower IF and still raise the day's stress substantially.

### Available lengths

The native catalog offers 1,037 duration choices across 256 families on a 15-minute grid. These yield 866 distinct prescriptions. When two families produce identical steps at the chosen length, the Library shows one result per goal. Name searches and favorites retain each family’s own ID. Most interval families add two or three steps to their original duration. A family can end sooner than the upper limit for its goal. The ceilings in minutes are 60 for recovery, 180 for ordinary endurance and tempo, 135 for sweet spot, 120 for threshold, 75 for VO₂ and 60 for anaerobic and sprint. The menu limits are editorial choices.

- Galileo, Voyager, Magellan and Rosetta also offer 195, 210, 225 and 240 minutes.
- Spindle Galaxy, NEOWISE and Hydrids have purpose-built 15-minute primers. Each starts with six minutes of warming up and has three efforts with complete breaks.
- Calendar replay retains older lengths and power targets. Files and assessments keep their authored steps. New native variants, including the shorter rides in the taper and return from time off, use quarter hours. Daily availability rounds down to the grid within the 30–240 minute plan range.

### Prescriptions and selection

1. Choose a family and format. Aero supports continuous efforts, over-unders, 30/15, 30/30 and 40/20 clusters, short anaerobic repeats, sprints, builds and waves. Sagitta has an explicitly authored hour. The planner can recognize simple repeated file patterns. It holds mixed targets, changing cadence and ladders intact. An assessment keeps its protocol.
2. Search repetition counts, effort durations, ordinary rests, set breaks and power together. The preferred work grows with the recipe's starting dose, up to a zone-specific window. The search retains complete cycles, gives no extra float after the last pulse and counts only the on-seconds as pulse work. It first tries the preferred power then steps down within the band. A costly option cannot beat an already better feasible option.
3. Assemble the exact ride. Budget the warm-up, optional opener, work, rests, release, extra endurance and cool-down. Keep preloading short, especially before severe efforts. Put the remaining aerobic work in waves of up to 15 minutes after the release. This prioritizes the quality set. A dedicated fatigued-state workout would need its own recipe.
4. Reject a rebuilt core if the full power trace breaches the unrounded IF, TSS or reserve checks. Recompute time in each band, label, level and metrics from the actual steps. A profile-independent recipe allows another device to reconstruct a calendar entry after an FTP change. Rider data influence selection and the preview.
5. Plans compare the resulting efforts with the rider's experience, progression, prior efforts and session budget. They can also choose an unchanged dose with structured easy riding when an expansion would overshoot progression, such as on a return from time off. Automatic suggestions check rider limits. Manual search keeps advanced choices accessible. An authored original can exceed current builder limits and gets a warning.

### Defaults open to calibration

These are Aero product choices. No published study establishes the following thresholds as universal completion limits. Work caps are minutes of effort in one scheduled ride. Windows limit the budget for building intensity, including space for the warm-up and finish. The columns for IF and TSS are independent ceilings on the entire session.

| Goal | Work cap, beginner / intermediate / experienced | Window | IF at 60 min | IF drop per extra hour | Extra TSS per hour |
| --- | --- | ---: | ---: | ---: | ---: |
| Tempo | 60 / 75 / 100 | 150 | .83 | .04 | 47 |
| Sweet spot | 45 / 60 / 75 | 120 | .87 | .05 | 48 |
| Threshold | 40 / 50 / 60 | 105 | .90 | .08 | 58 |
| VO₂ max | 15 / 22 / 30 | 75 | .91 | .11 | 46 |
| Anaerobic | 5 / 8 / 10 | 75 | .89 | .12 | 44 |
| Sprint | 3 / 4 / 5 | 60 | .86 | .12 | 43 |

For hard workouts, IF declines linearly after one hour with a floor of .72 on the ceiling. The TSS ceiling for the first hour is 100 × the squared 60-minute IF limit, prorated for shorter rides. Additional time earns only the marginal stress budget above. The same IF for a different duration has a different TSS. Neither metric alone captures short sprints. Long endurance variants reduce high targets as the ride grows. Standalone recovery suggestions stop at 60 minutes. Longer easy days in native plans use endurance rides.

- **Reserve.** Above critical power (CP), deduct the excess watts times seconds. Below CP, multiply the deficit by exp((power − CP) × seconds / W′). At CP, leave it alone. The smallest remaining fraction must be at least 15%. Where CP is missing, FTP is a proxy. The fallback W′ in joules is 75 times FTP in watts. Rider-specific checks can use Intervals.icu W′. These assumptions cannot establish that a rider will finish a workout.
- **Heart rate.** Use five non-overlapping bands of maximum HR, split at 60, 70, 80 and 90% to match Progress. Anchor FTP at the rider's threshold HR divided by max HR when plausible, otherwise 89%. Start at 50%, target a linear response from 42% at zero power, and use rise/fall time constants of 75/90 seconds. This avoids double counting the overlapping threshold-HR bands in the design draft.
- **Oxygen.** Estimate the target percentage as 10 + 0.9 × power as a percentage of estimated maximal aerobic power, capped at 100. Use the learned FTP-to-ramp-power ratio or .75. Start at 35% and use 38/45-second rise/fall constants. Peak and time ≥90% are rough comparisons. A VO₂ power interval can register zero estimated time ≥90%. Ramp power, oxygen uptake and HR can diverge. The model omits individual kinetics, the slow component, fatigue, heat and drift.
- **Interpretation.** Solve each exponential crossing analytically and count whole seconds including recovery. These estimates contribute a small tie-breaker among comparable workouts. They cannot override hard limits. Recorded HR stays separate. Compare predicted HR with recorded time in zone, completion, power reductions and perceived exertion by workout family before tuning these defaults. Direct validation of oxygen uptake requires gas analysis.

### Evidence and design references

- [Seiler et al. on work duration and intensity](https://pubmed.ncbi.nlm.nih.gov/21812820/) and a [2026 systematic review of 239 interval protocols](https://pubmed.ncbi.nlm.nih.gov/42237396/) support considering duration and power together. Longer repetitions yielded more time near VO₂max on average. [A cycling comparison of fixed and self-paced protocols](https://pubmed.ncbi.nlm.nih.gov/40328438/) shows why the format and pacing matter too. Preserve distinct short and long families.
- [Cycling recovery data from seven studies](https://pubmed.ncbi.nlm.nih.gov/40724066/) motivate tracking HR and oxygen separately during rests. [Welburn et al. on W′ reconstitution](https://pubmed.ncbi.nlm.nih.gov/40788399/) illustrate uncertainty in predicting exhaustion. [A review of durability in cycling](https://link.springer.com/article/10.1007/s00421-025-05885-0) informs the limit on prior work.
- TrainerRoad's public [Workout Levels](https://support.trainerroad.com/hc/trainerroad-support/articles/360061003592-workout-levels), [threshold examples](https://www.trainerroad.com/blog/threshold-intervals-for-cyclists-benefits-examples-and-tips-for-success/), [interval profiles](https://www.trainerroad.com/blog/interval-training-for-cyclists-interval-types-how-to-use-them) and [recovery discussion](https://www.trainerroad.com/blog/principles-of-recovery-intervals/) illustrate differences between workouts at similar load. [Riders discussing where to add Z2](https://www.trainerroad.com/forum/t/adding-z2-do-it-before-or-after-intervals/86119) provide practical context. Aero uses its own prescriptions and scoring. No proprietary TrainerRoad files or scoring model are included.

### Identity and compatibility

Each native family has a permanent ID, a generated technical name and an editable display name. Keep IDs unchanged even if they resemble an old theme. Change values in `stellar.mjs` to retheme the defaults. The desktop Rename action stores per-rider overrides. Use default removes an override. Technical names come from the prescription. The name never determines a native workout's type, structure or identity.

A bare ID keeps the original authored ride. Historical `@minutes` references replay the old power steps. New `~b1@minutes` variants rebuild the recipe and `~f1@minutes` variants preserve its dose. Keep those algorithms available and version the suffix before changing the resulting steps in a later release. Update paired clients before opening new plan IDs on them. Run `node --test tests/builder.test.mjs tests/focused.test.mjs` for worked examples, legacy checks and a catalog sweep.

## Integration choices

- Aero's native catalog contains 256 families in `focused.mjs`. See the workout builder above for how the length changes.
- [Domestique](https://github.com/platypus45/domestique) comes with Aero as the large catalog, in `workouts/library.dat`. `python workouts/update.py` updates it. It reads ZWO data from the ZIP in memory and never runs code from the repository. It keeps workouts that Domestique dropped, because plans may still hold them. The workouts are licensed under Apache 2.0, and `public/assets/workouts-license.txt` has the notice. At revision [7c8d54f6e3df](https://github.com/platypus45/domestique/tree/7c8d54f6e3dffc269b60267f9824981e61aadaff), 4,063 of 4,308 files imported. 239 contained FreeRide sections without ERG targets and six failed range checks. Counts can change. Only structured bike sessions are supported. Ramps use midpoint steps, usually 15 seconds, with up to 60 steps per ramp. Source names and descriptions may contain inconsistent times. Aero calculates from the underlying instructions.
- [Bluetooth Fitness Machine Service](https://www.bluetooth.com/specifications/specs/fitness-machine-service-1-0/) and [Bleak](https://bleak.readthedocs.io/en/latest/backends/index.html) provide native BLE access independent of browser Bluetooth availability. Aero requests control, starts the machine, sets target watts and checks responses. Pause, finish and lost contact trigger stop attempts. The physical trainer determines actual resistance behavior on a disconnect.
- [Plex Web](https://support.plex.tv/articles/200288666-opening-plex-web-app/) owns sign-in and playback. [Electron displays](https://www.electronjs.org/docs/latest/api/screen) provide monitor selection. Aero uses isolated application windows and requests placement from Hyprland and Sway on Linux.
- [Intervals.icu OpenAPI](https://intervals.icu/api/v1/docs) and [upload notes](https://forum.intervals.icu/t/api-access-to-intervals-icu/609?page=14) describe wellness and multipart uploads. Athlete 0 means the personal API key owner. Duplicate responses are handled. Check each connected destination separately.


## Desktop prototype

- [Wahoo device compatibility](https://support.wahoofitness.com/hc/en-us/articles/4409281095058-Device-Compatibility-for-Wahoo-smart-trainers-KICKR) and [ANT+ compatibility](https://support.wahoofitness.com/hc/en-us/articles/115001672490-Does-My-ANT-Unit-Work-With-the-KICKR-Smart-Trainer) informed the separate protocol choices. Aero assigns roles from services and profiles. Manufacturer names are labels only.
- [OpenANT](https://github.com/Tigge/openant) supplies ANT channel access. Aero incorporates the proportional correction from [DBYoder’s PR 9](https://github.com/VirgilOvid/Aero-Build/pull/9) with the 0.4.9 measurement buffers and response settings. Each interval starts with the previous applied correction scaled by target. After steady efforts at two targets, a regularized line fit through the last five minutes also separates a fixed watt difference from a proportional one. Either way the correction is bounded to 8% rounded to whole watts or 20 W, whichever is smaller. Pauses release the trainer. A short pause with the same devices can reuse the correction in the same ride. Saving it between rides was simulated and rejected: it helped for about the first minute, and could start the ride further off target after a calibration or a change of equipment. See the [sensor tests](docs/sensor-tests.md) for comparison methods and limitations. This is experimental.
- [Zwift Play protocol research](https://github.com/ajchellew/zwiftplay) informs the controller handshake. Compatibility with physical Play hardware needs testing.
- [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) protects saved keys when supported. The Gemini adapter uses [model discovery](https://ai.google.dev/api/models). Additional API adapters use [OpenAI chat](https://platform.openai.com/docs/api-reference/chat/create), [Anthropic Messages](https://platform.claude.com/docs/en/api/messages/create) and [Ollama chat](https://docs.ollama.com/api/chat).
- The UI calls a local authenticated service for hardware and recording. Workout math and controller routing are independent of Plex and the desktop shell. The Android app has native radio adapters. The service binds only to loopback. Phone sync is a second, separate listener on the home network, off by default. It uses TLS with its own certificate and answers only paired phones.
