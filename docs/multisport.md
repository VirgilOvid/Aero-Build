# Runs and swims in a plan

A plan can have runs and swims next to its rides. Choose the days in **Plan → Days**. A new triathlon plan starts with two runs and two swims a week, and other goals on the bike have **Add runs or swims**. Plans for a run have [their own rules](running.md). Without run or swim days, a plan is the same as before.

This is the first of three steps. Later ones could send the workouts to a watch, and change the plan after hard or missed runs. For now Aero plans, shows and checks off.

## How the plan is made

All sports share one week. `volume.mjs` divides its days, its time and its hard workouts, by the rules of [the running method](running.md). `planner.mjs` then makes the rides and `sports.mjs` the runs and swims.

### How much

**One budget.** For a triathlon, the first week has the hours of the last four weeks, in all sports together. It grows by at most 10% a week, to one peak in the last week before the taper. When nobody knows the hours, it starts at 65% of the peak. Runs and swims have their own shares, which grow the same way, and the rides get the rest. The long ride is the last one to get shorter.

**Next to a goal on the bike**, the week is as long as it would be with rides only. Runs and swims take their time from them.

**The biggest week**, for new, regular and experienced athletes:

| | All sports | Runs | Longest run | Swims |
| --- | ---: | ---: | ---: | ---: |
| Sprint | 3:30, 5:00, 7:00 | 1:10, 1:40, 2:30 | 0:35, 0:45, 1:00 | 1:00, 1:15, 1:45 |
| Olympic | 6:00, 8:00, 10:00 | 2:00, 2:45, 4:00 | 0:55, 1:10, 1:25 | 1:15, 1:45, 2:30 |
| Half | 8:00, 10:30, 13:30 | 2:45, 3:30, 4:45 | 1:20, 1:35, 1:50 | 1:30, 2:15, 3:00 |
| Full | 11:30, 14:30, 18:00 | 4:45, 5:00, 5:45 | 2:20, 2:30, 2:40 | 2:00, 2:30, 3:30 |

Less is always possible, with shorter rides or the **Run time** and **Swim time** sliders. Who does more already keeps it.

**The level of a runner** is the running of the last four weeks: regular from 1 h 30 a week, experienced from 3 h 30. The experience on the bike doesn't count. Without Intervals.icu, **Runs now** asks for it.

**No running yet.** The first long run is 30 minutes, without walks between. Aero says so when a plan has too few weeks to build up the runs for its goal.

**Easy weeks** are as long as the week before. The long run is a quarter shorter, and the bike gets its time.

**Longest run.** It's at most half of the week's running, and at most 10% longer than the longest one of the last 30 days, or 3 minutes while it's short. For the half and the full distance, it comes about three weeks before the event.

**Taper.** 65% of the runs and swims, then 50%. Nothing is planned for the day before the event.

### Which days

**A free day.** If all seven days are chosen, one of them stays free, where the least is lost. The setup says which.

**Runs a week.** Three for new runners and never two days in a row, four for regular and five for experienced ones.

**Hard workouts.** At most three a week in all sports together, two for beginners and with Extra recovery, and one a day. For a triathlon that's one of each sport. The legs have a day between two hard ones. Hard workouts, the long ride and the long run are never on three days in a row. New runners have no hard runs, so they get another hard ride. The same goes for goals on the bike.

**Long run.** It isn't on the day of the long ride, and a day at the weekend comes first. New runners get another day than the one after the long ride, if there is one. A run on the day of the long ride is a short one, straight off the bike.

### Which workouts

| Phase | Hard run | Other runs | Hard swim |
| --- | --- | --- | --- |
| Base | Short hills, then 2 min pieces | Strides or short hills in two of them | Speed, then threshold |
| Build | Threshold | The same | Threshold |
| Specialty | Near the pace of the event: fast for a sprint, threshold for the Olympic, tempo for the half, steady for the full distance. For the half and the full distance, every second week it's in the long run | Strides | Threshold |
| Easy week | None | Strides | None |
| Taper | Short threshold, and none in the last three days | Strides | One |

In one workout, threshold takes at most 10% of the week's running and fast pieces 8%. The other swims are easy or for endurance.

### What it comes to

![Hours a week in the first version and now](multisport-weeks.png)

Four athletes with a 16-week plan, before and after the rules above:

| | Hours a week | Biggest week | Hard workouts in a week | Weeks without a free day |
| --- | ---: | ---: | ---: | ---: |
| Olympic, never ran | 6.1 → 4.6 | 7.7 → 5.9 | 4 → 2 | 0 → 0 |
| Olympic, runs 1½ h a week | 7.0 → 6.1 | 8.6 → 8.0 | 5 → 3 | 0 → 0 |
| Half, runs 2½ h a week | 11.0 → 8.7 | 12.8 → 10.1 | 4 → 3 | 15 → 0 |
| Full, runs 3 h a week | 14.0 → 11.4 | 16.4 → 14.2 | 4 → 3 | 15 → 0 |

Published plans have about 2 to 5 hours a week for a sprint, 7 to 8 for the Olympic distance ([4.6 for beginners](https://www.myprocoach.net/free-training-plans/olympic-triathlon/)), 8 to 12 for the half and 11 to 14 for the full. Running in them is 0:47–1:19, 1:52–2:49, 2:43 and 3:30–4:41. The sources are in [the running method](running.md#where-this-comes-from).

### Paces and load

**Paces** of runs follow from a race, as in [the running method](running.md#the-paces). Those of swims are parts of the speed at threshold, the best pace for 1,500 m. Both come from Intervals.icu, or from the fields in **Plan → Fitness**. Without one, workouts say how they should feel.

**Load.** Planned runs and swims have an estimated load: hours × 100 × speed², and speed³ for a swim, with the speed as a part of threshold.

## How imported runs and swims count

Runs and swims come from Intervals.icu, which gets them from the watch. `sessions.mjs` compares them with the plan after each sync. It only looks at the sport, the day and the length, because the watch had the rest.

1. **The same day.** A run on the day of a planned run is that run if it has at least half of the time. All runs of a day count together. Two recordings of the same run count once. For a swim, the distance counts if it's nearer, because many watches leave out the rests.
2. **Another day.** A planned run that is still open after its day takes one from up to two days before or after, in the same week from Monday to Sunday. It must be about as long, 75 to 134% of the plan, and not taken yet. The nearest goes first.
3. **What is left** on the planned day counts as a short one.

From 80% on it's done, and below that it's short. The rest stays on the calendar as an extra run.

**By hand.** **Mark as done** works without Intervals.icu. The run then has the planned time and distance, and both can be changed. Without another distance, it follows the time, and the load always does. It counts in the fitness that Aero estimates, in Progress and in the sums of the calendar, until a real run is there. That one takes its place. **Undo** takes it off. **Don't count** takes a wrong run off, and it doesn't come back.

**Choose recording** links a planned run or swim with one that Aero didn't find, or found wrongly. It lists those of the same sport from up to a week before or after, the nearest day first. The chosen one counts whatever its day and length, and before all the rules above. A recording counts only once: if another planned run had it, that one looks again.

**Load** comes from Intervals.icu, once. Matching doesn't add anything to it, and Aero writes nothing to the activity.

**What can't be matched.** Activities that came to Intervals.icu from Strava have only a day, so they need **Mark as done**. The same goes for runs in imported files and in Health Connect: Aero reads only rides there.

**Changes.** Time off moves or drops runs and swims with the rides. A new plan replaces what is left, and what is done stays. An Aero account keeps them the same on each device.

## Where the rules come from

[The running method](running.md) has most of the sources. Search extracts and abstracts were read, not the full papers. Nobody has tested this planner on athletes, and no coach has reviewed it.

- **Single runs.** [A study of 5,205 runners](https://pmc.ncbi.nlm.nih.gov/articles/PMC12421110) found more injuries after a run more than 10% longer than the longest of the 30 days before. The change from week to week didn't predict them as well. So the limit for one run is the stricter rule here, and 10% a week is a coaching habit.
- **Injuries of triathletes.** Running and earlier injuries [stood out in one study](https://pubmed.ncbi.nlm.nih.gov/12723674/). [In a survey](https://pubmed.ncbi.nlm.nih.gov/15712500), swimming had no effect. This is why runs start low and swims don't count as hard days.
- **Runs off the bike.** [One small study](https://pubmed.ncbi.nlm.nih.gov/12230335/) found that they make the change from bike to run better, and not the race as a whole. Aero plans them short.
- **Easy and hard.** [Amateurs before a half distance race](https://pmc.ncbi.nlm.nih.gov/articles/PMC6873141) did most of their training easy, and more time in the middle zone went with faster races. That is a link, not a cause.
- **Taper.** The same as for the rides: [27 studies](https://pubmed.ncbi.nlm.nih.gov/17762369/) favor about two weeks with 41 to 60% less volume and the same intensity. [Triathletes](https://pubmed.ncbi.nlm.nih.gov/10029340/) gained from one too.
- **Swim threshold.** The best pace for 1,500 m stands in for the threshold. [Critical swim speed](https://pmc.ncbi.nlm.nih.gov/articles/PMC6359490), the usual test, has limits of its own.

The biggest weeks, three hard workouts a week, no hard run beside a hard ride, the days for the long run, the shares in the taper and the paces are coaching choices.
