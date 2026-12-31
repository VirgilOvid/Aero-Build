# Runs and swims in a plan

**These plans are too much training and must not be released as they are.** The amounts below will be rebuilt on [the running method](running.md). The matching stays.

A plan can have runs and swims next to its rides. Choose the days in **Plan → Days**. Triathlon goals ask for them, and other goals have **Add runs or swims**. Without run or swim days, a plan is the same as before.

This is the first of three steps. Later ones could send the workouts to a watch, and change the plan after hard or missed runs. For now Aero plans, shows and checks off.

## How the plan is made

`planner.mjs` makes the rides. `sports.mjs` then puts the runs and swims around them.

**Hard days.** The legs get about three hard days a week, rides and runs together, and two for beginners and with Extra recovery. With two or more runs, one hard ride makes room for one hard run. The hard run is never on the day before or after a hard ride. It can be on the same day, after the ride, so that the next day is easy. If no day fits, all runs are easy. Swims don't count as hard for the legs.

**Long run.** It isn't on the day of the long ride, and a day at the weekend comes first. A run on the day of the long ride is a short one, straight off the bike.

**Where it starts.** The first week is what the athlete did in the last four weeks, as far as Intervals.icu knows. Without Intervals.icu it's 60% of the chosen time. A first run ever is 20 minutes.

**How it grows.** A week has at most 10% more than the last one, up to the chosen time. No run is more than 10% longer than the longest one of the last 30 days, except that a run is never under 20 minutes, or 15 off the bike.

**Phases.** They are the ones of the rides.

| Phase | Hard run | Swims |
| --- | --- | --- |
| Base | Strides, then short tempo sets | Threshold, endurance and speed. Threshold is on a day without a hard ride if there is one |
| Build | Threshold. For a sprint triathlon, every second week faster | The same |
| Specialty | Near the pace of the event: fast for a sprint, threshold for the Olympic, tempo for the half, steady for the full distance | The same, with 400 m sets for the half and full distance |
| Easy week | None. The time stays, as with the rides | Easy |
| Taper | Short, and none in the last three days. 65% of the time, then 50% | One hard swim, then easy |

Nothing is planned for the day before the event.

**Paces** are parts of the speed at threshold: about 80% for easy runs, 94% for tempo, 100% for threshold and 105% for fast ones. The threshold is the best pace for an hour of running, and for 1,500 m of swimming. It comes from Intervals.icu, or from the fields in **Plan → Fitness**. Without one, workouts say how they should feel.

**Load.** Planned runs and swims have an estimated load: hours × 100 × speed², and speed³ for a swim, with the speed as a part of threshold.

## How imported runs and swims count

Runs and swims come from Intervals.icu, which gets them from the watch. `sessions.mjs` compares them with the plan after each sync. It only looks at the sport, the day and the length, because the watch had the rest.

1. **The same day.** A run on the day of a planned run is that run if it has at least half of the time. All runs of a day count together. Two recordings of the same run count once. For a swim, the distance counts if it's nearer, because many watches leave out the rests.
2. **Another day.** A planned run that is still open after its day takes one from up to two days before or after, in the same week from Monday to Sunday. It must be about as long, 75 to 134% of the plan, and not taken yet. The nearest goes first.
3. **What is left** on the planned day counts as a short one.

From 80% on it's done, and below that it's short. The rest stays on the calendar as an extra run.

**By hand.** **Mark as done** works without Intervals.icu. The planned load then counts in the fitness that Aero estimates, until a real run is there. That one takes its place. **Don't count** takes a wrong run off, and it doesn't come back.

**Load** comes from Intervals.icu, once. Matching doesn't add anything to it, and Aero writes nothing back.

**What can't be matched.** Activities that came to Intervals.icu from Strava have only a day, so they need **Mark as done**. The same goes for runs in imported files and in Health Connect: Aero reads only rides there.

**Changes.** Time off moves or drops runs and swims with the rides. A new plan replaces what is left, and what is done stays. An Aero account keeps them the same on each device.

## Where the rules come from

Search extracts and abstracts were read, not the full papers. Nobody has tested this planner on athletes.

- **Single runs.** [A study of 5,205 runners](https://pmc.ncbi.nlm.nih.gov/articles/PMC12421110) found more injuries after a run more than 10% longer than the longest of the 30 days before. The change from week to week didn't predict them as well. So the limit for one run is the stricter rule here, and 10% a week is a coaching habit.
- **Injuries of triathletes.** Running and earlier injuries [stood out in one study](https://pubmed.ncbi.nlm.nih.gov/12723674/). [In a survey](https://pubmed.ncbi.nlm.nih.gov/15712500), swimming had no effect. This is why runs start low and swims don't count as hard days.
- **Runs off the bike.** [One small study](https://pubmed.ncbi.nlm.nih.gov/12230335/) found that they make the change from bike to run better, and not the race as a whole. Aero plans them short.
- **Easy and hard.** [Amateurs before a half distance race](https://pmc.ncbi.nlm.nih.gov/articles/PMC6873141) did most of their training easy, and more time in the middle zone went with faster races. That is a link, not a cause.
- **Taper.** The same as for the rides: [27 studies](https://pubmed.ncbi.nlm.nih.gov/17762369/) favor about two weeks with 41 to 60% less volume and the same intensity. [Triathletes](https://pubmed.ncbi.nlm.nih.gov/10029340/) gained from one too.
- **Swim threshold.** The best pace for 1,500 m stands in for the threshold. [Critical swim speed](https://pmc.ncbi.nlm.nih.gov/articles/PMC6359490), the usual test, has limits of its own.

Three hard days a week, no hard run beside a hard ride, the days for the long run, the shares in the taper and the paces are coaching choices.
