# Rider data and workout styles

## Generate workouts in the Library

Open **New → Generate workouts**, choose a type, a length and optionally a style, then **Generate**. This clears the filters and shows up to 24 workouts. **Generate again** tries to avoid the last batch. If nothing new fits a narrow request, earlier workouts can return. Favorite or schedule a ride to keep it. **All workouts** goes back to the catalog.

Both catalogs include a daily selection for plans and suggestions. The generator supports endurance, tempo, sweet spot, threshold, VO₂ max, anaerobic and sprint. Recovery rides and tests retain their original prescriptions. Available lengths vary by objective. The builder uses focused catalog doses, rider experience and style preferences to choose repetition count, pacing, effort lengths and recovery. It checks full-session load, level, work limits and modeled reserve. It does not guarantee equivalent difficulty between styles. Use the displayed levels and the daily readiness guidance.

Generated IDs record construction choices independently of the current rider. A saved ride keeps its steps when the load rules change, and a test pins the steps of gen1. Changes to them need a new version (gen2). The original catalog and 0.5.0 IDs remain available. Run `node tests/variety-report.mjs > report.html` to inspect the actual one-hour sweet spot batch. The regression suite counts distinct work patterns with recovery lengths removed and compares saved efforts against playback from an empty library.

## First ride after upgrading

Open **Settings → Connections → Rider data** on a computer, or **Settings → Rider data** on a phone. Existing Aero recordings, saved plans, levels and workout IDs stay in place. The new per-rider IndexedDB store starts empty. Choose a variety, then import a few weeks of rides or a single file. Check possible matches before relying on load. The new history is local to this installation. Export a separate history JSON before moving devices.

## Workouts and coaching

The 0.5.0 library retains 39 fixed-duration variants across 12 styles. Every family has a 60-minute workout. Depending on the family, 45, 75 and 90 minutes are also available. Longer rides include aerobic riding. Durations have separate IDs. Changing an existing trace requires a new ID to keep scheduled workouts reproducible.

| Family | Main work in the one-hour version |
| --- | --- |
| Drift | Three rolling endurance waves |
| Orbit | Three sustained 12-minute efforts at 82% FTP |
| Sunrise | Three 12-minute ramps from 88 to 94% |
| Zenith | Five six-minute efforts peaking at 94% in the middle set |
| Twin Peaks | Three double pyramids from 95 to 104% |
| Switchback | Three sets alternating 90 seconds at 95% with 30 at 104% |
| Eclipse | Sustained effort, over-unders and a closing ramp |
| Comet | Five hard starts followed by sustained work and an aerobic tail |
| Pulsar | Three groups of six microbursts with progressively longer recoveries |
| Meteor | Three sets of four progressively shorter, harder efforts |
| Solstice | Three threshold blocks with rising finishes |
| Altair Rise | Three 12-minute staircases at 88, 91 and 94% |

Use the library style filter or **Different style** in alternates. New recipes pass Aero's load and reserve checks. Work-band minutes exclude recoveries. Difficulty uses Aero's level calculation and a bounded adjustment for above-FTP work on harder new variants. This is a heuristic, without validated individual failure probabilities.

Library starts provide a small preference signal. Post-ride enjoyment is separate from perceived exertion. Scores decay and are tracked by category and style. Familiar favors previous choices, Balanced gently rotates styles and Adventurous penalizes recent repeats more strongly. Override a score with Less, Neutral or More, or reset learning. The planner and suggestions rank eligible workouts using these signals. A 90-day power curve provides a small ranking adjustment when enough history exists. Recorded bests reflect observed efforts, which can be submaximal. They never silently replace FTP.

## Import and review

- FIT supports one cycling session per file. TCX supports timestamped Biking activities. ZIP accepts these formats and CSV. Split individual files over 100 MB or archives with over 150 MB of supported expanded contents. Import in batches on memory-limited devices.
- CSV accepts summary rows. Use ISO timestamps with UTC offsets. Seconds and start are required. Optional columns include id, name, type, meters, avgWatts and tss. Supply a stable unique ID when available.
- Example CSV

```csv
start,seconds,name,meters,avgWatts,tss
2026-11-10T08:30:00-05:00,3600,Endurance,28000,165,45
```

Imports run on demand. The date range applies to online reads and range exclusions. The next import starts at the last saved end date to overlap the boundary. Cancel before saving discards the batch. Check issue counts for rejected files or unavailable streams. Repeating the same file updates the same identity. Each successful batch commits in one local transaction.

The matcher compares ride timestamps, duration and corroborating distance, power or load. Exact starts and durations can match alone. Uncertain overlaps remain separate until merged, so they may inflate load until reviewed. **Separate ride** undoes a merge. Auto-selection favors power and heart-rate coverage, with credit for reported stress. Choose the **Main copy** by hand, or take heart rate or cadence from another copy. Secondary channels require exact wall-clock matches. Aero never sums duplicate stress scores. An existing matched Aero log takes precedence for training load.

Leave a copy out, or keep it out of the training load or the best power. Excluding one copy can promote another. Range exclusion applies to all listed external copies in that range. Deleting an import blocks its identity on future imports until cleared. Original recordings and upstream accounts are unaffected. Stress estimates require uninterrupted power and use the current FTP. **Recalculate** after changing FTP to update estimated stress. Missing samples break continuous power efforts. Summary-only rides cannot establish power records.

## Connections and release checks

- Intervals.icu uses the existing rider connection. History reads request cycling summaries and available streams in date batches. The importer skips Strava-origin rows. Existing Intervals calendar functionality is separate.
- Android Health Connect requests workout, sleep, resting heart rate and HRV read permissions. Longer ranges may require history access. Recovery uses Health Connect when current Intervals wellness is absent. This connector imports cycling summaries only. Verify on a physical device with partial permissions, denied history access and overlapping sources before releasing. Check Play health declarations and the [privacy policy](../server/pages/privacy.md).
- Desktop Wahoo and TrainingPeaks adapters are experimental, and hidden until their credentials are set. Partner registration and approved scopes are required. Register the loopback callback `http://127.0.0.1:18739/callback`. The Python process reads `AERO_WAHOO_CLIENT_ID` for PKCE, or `AERO_TRAININGPEAKS_CLIENT_ID` and `AERO_TRAININGPEAKS_CLIENT_SECRET` in a trusted development environment. Never ship private client secrets in an installer. A confidential-client rollout requires a trusted token service or an approved public-client flow. Confirm endpoints, scopes, timestamps, units and pagination against authorized accounts before enabling production use. These readers currently request completed summaries. Tokens remain in memory until disconnect, expiry or restart.
- No credentials are included. The history JSON contains personal data in plain text. Store privately. Restore replaces the current history after validation and confirmation. Undo restores the immediately preceding copy. **Delete imported rides** removes the undo copy, sync information and match decisions while retaining workout preferences. Use the existing Aero backup for native rides.

## Verification

Run `npm run build`, `npm test`, `python -m unittest discover -s tests`, `npm run check:mobile` and `npm run android:sync`. Native Android compilation and live account consent are separate release checks. The automated fixtures cover workout constraints, preference isolation, repeated imports, partial matches, alignment, backup validation and provider response normalization.
