import test from "node:test";
import assert from "node:assert/strict";
import {
  atPosition,
  offPosition,
  sliderPosition,
  listed,
  withinRanges,
  rangeText,
  sliders,
} from "../filters.mjs";
import {
  parseQuery,
  describeQuery,
  coachQuery,
  searchLibrary,
  overrideQuery,
  selectedChips,
  recommend,
  alternativesFor,
  copyOf,
} from "../search.mjs";
import { workout } from "../training.mjs";
import { BUILTIN } from "../builtin.mjs";
import { kindOf } from "../levels.mjs";
const sample = (name, minutes, power) =>
  workout({ id: name, name, blocks: [["Main", minutes * 60, power]] });
const lib = [
  sample("Thirty", 30, 54),
  sample("Threshold 45", 45, 100),
  sample("Threshold 60", 60, 100),
  sample("Spot 30", 30, 88),
  sample("Spot 70", 70, 94),
  sample("Spot 90", 90, 90),
  sample("Endurance", 180, 71),
  sample("VO2", 45, 110),
  sample("Long", 181, 71),
];
const search = (s) => searchLibrary(lib, parseQuery(s)).map((w) => w.id);
test("Duration has a separate inactive position, 15-minute increments and inclusive ends", () => {
  const values = [];
  for (let n = offPosition("minutes"); n <= 240; n += sliders.minutes.step) {
    const r = atPosition("minutes", n);
    assert.equal(sliderPosition("minutes", r), n);
    values.push(rangeText("minutes", r));
  }
  assert.equal(values.length, 17);
  assert.deepEqual(values.slice(0, 4), [
    "Off",
    "≤ 15 min",
    "30 ± 15 min",
    "45 ± 15 min",
  ]);
  assert.equal(values.at(-2), "225 ± 15 min");
  assert.equal(values.at(-1), "≥ 4 h");
  for (const [secs, ...positions] of [
    [600, 0, 15],
    [900, 0, 15, 30],
    [901, 0, 30],
    [2700, 0, 30, 45, 60],
    [3600, 0, 45, 60, 75],
    [4500, 0, 60, 75, 90],
    [4501, 0, 75, 90],
    [10799, 0, 165, 180],
    [10800, 0, 165, 180, 195],
    [36000, 0, 240],
  ]) {
    const ride = { durationSec: secs, durationMin: Math.ceil(secs / 60) };
    const found = [];
    for (let n = 0; n <= 240; n += 15)
      if (withinRanges(ride, { minutes: atPosition("minutes", n) })) found.push(n);
    assert.deepEqual(found, positions, secs + " s");
  }
});
test("The duration slider lists exact lengths first, then the 15-minute buffer", () => {
  const rides = [75, 44, 61, 60, 45, 76, 60, 52].map((n, i) =>
    sample(n + (i === 6 ? " again" : ""), n, 60),
  );
  const at = (n, q = "", options) =>
    searchLibrary(rides, parseQuery(q), {
      duration: atPosition("minutes", n),
      ...options,
    }).map((w) => w.id);
  assert.deepEqual(at(60), ["60", "60 again", "61", "52", "75", "45"]);
  assert.deepEqual(at(180), []);
  assert.deepEqual(at(15), []);
  // Exact length wins over a better workout inside the buffer.
  const poor = threshold("exact", 60, 9);
  const good = threshold("near", 62, 32);
  assert.deepEqual(
    searchLibrary([good, poor], parseQuery("threshold"), {
      duration: atPosition("minutes", 60),
    }),
    [poor, good],
  );
  // The ends are open, nearest first.
  const ends = [5, 15, 10, 200, 180, 300, 90].map((n) => sample(String(n), n, 60));
  const end = (n) =>
    searchLibrary(ends, parseQuery(""), { duration: atPosition("minutes", n) }).map(
      (w) => w.id,
    );
  assert.deepEqual(end(15), ["15", "10", "5"]);
  assert.deepEqual(end(180), ["180"]);
  assert.deepEqual(end(240), ["300"]);
});
test("The level slider lists the level first, then one up and down", () => {
  const rides = [2.9, 3.9, 5, 4.5, 6, 4, 6.1, 3].map((level, i) => ({ ...sample("L" + level, i < 4 ? 60 : 50, 60), level }));
  const at = (n, minutes) => {
    const ranges = { level: atPosition("level", n), ...(minutes && { minutes: atPosition("minutes", minutes) }) };
    return searchLibrary(rides, parseQuery(""), { duration: ranges.minutes, level: ranges.level.target })
      .filter((w) => withinRanges(w, ranges))
      .map((w) => w.level);
  };
  assert.deepEqual(at(5).slice(0, 2).sort(), [4.5, 5]);
  assert.deepEqual(at(5).sort(), [4, 4.5, 5, 6]);
  assert.deepEqual(at(1), []);
  assert.deepEqual(at(10), []);
  // The exact length still comes before the level.
  assert.deepEqual(at(4, 60).slice(0, 2).sort(), [3.9, 4.5]);
  assert.deepEqual(at(4, 60).slice(2), [5, 4, 3]);
  assert.equal(rangeText("level", atPosition("level", 1)), "1 ± 1");
  assert.equal(sliderPosition("level", atPosition("level", 7)), 7);
  assert.equal(rangeText("level", {}), "Off");
});
test("Every position of the level slider changes the list", () => {
  const library = Array.from({ length: 91 }, (_, i) => ({ ...sample("w" + i, 60, 60), level: (i + 10) / 10 }));
  const lists = new Set();
  for (let n = 0; n <= 10; n++)
    lists.add(library.filter((w) => withinRanges(w, { level: atPosition("level", n) })).map((w) => w.id).join());
  assert.equal(lists.size, 11);
});
test("Each slider clears its own manual bounds without touching the others", () => {
  const w = sample("Long workout", 210, 105);
  const ranges = {
    minutes: { max: 120 },
    tss: { max: 70 },
    level: { min: 10.1 },
  };
  for (const id of ["minutes", "level", "tss"]) {
    assert.equal(withinRanges(w, ranges), false);
    ranges[id] = atPosition(id, offPosition(id));
    assert.deepEqual(ranges[id], {});
  }
  assert.equal(withinRanges(w, ranges), true);
  assert.equal(withinRanges(w, { minutes: { min: 210, max: 210 } }), true);
  assert.equal(withinRanges(w, { tss: { max: 0 } }), false);
});
test("Time phrases, ranges, inclusivity and hours", () => {
  for (const [s, n] of [
    ["an hour 45 training ride", 105],
    ["an hour and thirty", 90],
    ["an hour and a half", 90],
    ["1h30", 90],
    ["1:30", 90],
    ["one hour", 60],
    ["2.5 hours", 150],
    ["forty-five minutes", 45],
    ["half an hour", 30],
  ])
    assert.equal(parseQuery(s).branches[0].limits.minutes?.target, n, s);
  for (const s of [
    "45 minutes or less",
    "I have 45m",
    "I only have 45 minutes",
    "up to 45m",
    "I only have 45 min at threshold",
    "max 45 min",
  ])
    assert.equal(parseQuery(s).branches[0].limits.minutes.max, 45, s);
  assert.deepEqual(search("3 hours or longer"), ["Endurance", "Long"]);
  assert.deepEqual(search("over 3h"), ["Long"]);
  assert.deepEqual(search("under 45 minutes").sort(), ["Spot 30", "Thirty"]);
  assert.deepEqual(search("between 45 and 60 min, threshold").sort(), [
    "Threshold 45",
    "Threshold 60",
  ]);
  assert.deepEqual(search("z2 180m+"), ["Endurance", "Long"]);
});
test("Comfort and recovery stay distinct from ride time", () => {
  for (const s of [
    "5 hours of sleep, can ride 45m",
    "slept five hours, only forty five minutes to ride",
    "heavy legs, only 45 minutes before work",
  ]) {
    const q = coachQuery(s);
    assert.equal(q.tired, true, s);
    assert.equal(q.branches[0].limits.minutes.max, 45, s);
    assert.equal(recommend(lib, q).primaryId, "Thirty", s);
  }
  assert.equal(coachQuery("not tired, slept 8h").tired, false);
  assert.equal(
    coachQuery("slept 8h, 30m left").branches[0].limits.minutes.max,
    30,
  );
});
test("A short threshold session or a longer sweet spot is a real union", () => {
  assert.deepEqual(
    search("45 minutes threshold or longer sweet spot").slice(0, 2),
    ["Threshold 45", "Spot 90"],
  );
  assert.deepEqual(search("45 minutes threshold or longer sweet spot").sort(), [
    "Spot 70",
    "Spot 90",
    "Threshold 45",
  ]);
  assert.deepEqual(
    search("threshold up to 45 min or sweet spot up to 90 min").sort(),
    ["Spot 30", "Spot 70", "Spot 90", "Threshold 45"],
  );
  assert.deepEqual(search("sweet spot, no VO2, 60 to 75 min"), ["Spot 70"]);
  assert.deepEqual(search("threshold, no sprints, IF ≤ 1 and TSS < 80"), [
    "Threshold 45",
  ]);
  assert.ok(!search("No VO2").includes("VO2"));
  assert.ok(search("any duration, harder ride").includes("Threshold 60"));
  assert.deepEqual(search("sweet spot, TSS 35-50, IF .90"), ["Spot 30"]);
  assert.equal(search("madeupword").length, 0);
});
test("Look up intervals, accents and misspellings by local name and structure", () => {
  const rides = BUILTIN.map(workout);
  assert.ok(
    searchLibrary(rides, parseQuery("sweet spot 3×12")).some((w) =>
      w.name.includes("3x12"),
    ),
  );
  for (const name of ["Rønnestad", "ronnestad", "ronnestda"])
    assert.ok(
      searchLibrary(rides, parseQuery(name))[0].name.includes("Ronnestad"),
    );
});
test("Local constraints survive provider errors and coach chip changes", () => {
  const q = coachQuery("45m threshold", {
    focus: "sweet",
    zone: 2,
    minutes: 90,
  });
  assert.deepEqual(selectedChips(q), { focus: "threshold", time: "45m" });
  const any = overrideQuery(q, "time", "Any");
  assert.deepEqual(selectedChips(any), { focus: "threshold", time: "Any" });
  assert.deepEqual(selectedChips(overrideQuery(any, "focus", "sweet")), {
    focus: "sweet",
    time: "Any",
  });
  assert.equal(describeQuery(q), "Target 45 min · Threshold");
  assert.equal(recommend(lib, q).primaryId, "Threshold 45");
});
test("Negated lists stay exclusions across alternatives", () => {
  for (const note of [
    "45 min with no sprints, VO2 or threshold",
    "I don't want to do sprints or vo2max and threshold efforts, 45 min",
    "45 min without any sprints, VO2, or threshold",
    "skip the sprints and Zone 5 or Z4, I have 45 minutes",
  ]) {
    const q = parseQuery(note);
    assert.equal(q.branches.length, 1, note);
    assert.deepEqual(q.branches[0].avoid, [7, 5, 4], note);
    assert.deepEqual(q.branches[0].terms, [], note);
    const expected = ["Spot 30", "Thirty"];
    if (q.branches[0].limits.minutes.target)
      expected.push("Spot 70", "Spot 90", "Endurance", "Long");
    assert.deepEqual(search(note).sort(), expected.sort());
  }
  const alternatives = parseQuery("endurance or sweet spot, no sprints");
  assert.deepEqual(
    alternatives.branches.map((b) => b.avoid),
    [[7], [7]],
  );
  assert.deepEqual(
    alternatives.branches.map((b) => b.focus),
    [[2], ["sweet"]],
  );
  assert.deepEqual(coachQuery("no hard efforts").branches[0].avoid, ["hard"]);
  assert.deepEqual(search("30 to 45 mins easy, nothing too hard"), ["Thirty"]);
  assert.deepEqual(search("I can spare 30 minutes before dinner").sort(), [
    "Spot 30",
    "Thirty",
  ]);
});
test("Exact titles work even when the blocks have a different training focus", () => {
  const rides = BUILTIN.map(workout);
  for (const w of rides)
    assert.equal(searchLibrary(rides, parseQuery(w.name))[0]?.id, w.id, w.name);
  const named = sample("Late Night Threshold", 75, 65);
  const phrases = [named, sample("Late Night Chill", 45, 60)];
  const q = coachQuery("“Night Threshold”", {
    focus: "threshold",
    minutes: 30,
  });
  assert.deepEqual(searchLibrary(phrases, q), [named]);
  assert.deepEqual(searchLibrary(phrases, overrideQuery(q, "time", "30m")), []);
  assert.deepEqual(recommend(phrases, q, { shortSleep: true }).matches, []);
  assert.deepEqual(
    searchLibrary([sample("Under 45 min", 60, 70)], parseQuery("under 45 min")),
    [],
  );
});

function threshold(id, total, work, level = 4) {
  return workout({
    id,
    name: id,
    level,
    blocks: [
      ["Endurance", (total - work) * 60, 65],
      ["Work", work * 60, 100],
    ],
  });
}

test("Duration and sustained work rank results from the slider and text", () => {
  const rides = [
    threshold("brief", 90, 10),
    threshold("near", 85, 45),
    threshold("solid", 90, 48),
    threshold("short", 45, 35),
  ];
  const ordered = [rides[2], rides[1], rides[0], rides[3]];
  assert.deepEqual(
    searchLibrary(rides, parseQuery("an hour thirty threshold effort")),
    ordered,
  );
  assert.deepEqual(
    searchLibrary(rides, parseQuery(""), {
      duration: atPosition("minutes", 90),
      zones: [4],
    }),
    [rides[2], rides[0], rides[1]],
  );
  assert.deepEqual(
    searchLibrary(rides, parseQuery("exactly 90 min threshold")),
    [rides[2], rides[0]],
  );
  assert.deepEqual(
    searchLibrary(rides, parseQuery(""), {
      duration: { max: 90 },
    }),
    [rides[0], rides[2], rides[1], rides[3]],
  );
  assert.deepEqual(searchLibrary(rides, parseQuery("I only have 85 minutes")), [
    rides[1],
    rides[3],
  ]);
  const durations = [90, 60, 106, 105, 100].map((n) =>
    sample(String(n), n, 70),
  );
  assert.deepEqual(
    searchLibrary(durations, parseQuery("an hour forty-five endurance")).map(
      (w) => w.durationMin,
    ),
    [105, 106, 100, 90, 60],
  );
});
test("Wall clock duration and work in zone are separate targets", () => {
  const q = parseQuery("two hours with 30 minutes at threshold");
  const best = threshold("ideal", 120, 30);
  const rides = [
    threshold("wrong dose", 120, 60),
    threshold("short", 30, 25),
    sample("sweet", 120, 92),
    best,
  ];
  assert.deepEqual(searchLibrary(rides, q), [best, rides[0], rides[1]]);
  assert.equal(
    recommend(rides, coachQuery("two hours with 30 minutes at threshold"))
      .primaryId,
    "ideal",
  );
  assert.deepEqual(search("easy spin, no hard efforts"), ["Thirty"]);
});
test("Coach respects progression and allows an explicit readiness override", () => {
  const rides = [
    threshold("hard", 90, 50, 9),
    threshold("steady", 90, 48, 4),
    lib[0],
  ];
  const q = coachQuery("heavy legs, an hour thirty threshold");
  assert.equal(searchLibrary(rides, q)[0].id, "hard");
  assert.equal(recommend(rides, q).primaryId, "Thirty");
  const rec = recommend(rides, q, {}, [], {
    ignoreReadiness: true,
    levels: { threshold: 4 },
  });
  assert.equal(rec.primaryId, "steady");
  assert.equal(rec.recovery, false);
  assert.ok(rec.reason);
});
test("Alternatives keep focus and obey the selected direction", () => {
  const anchor = threshold("original", 90, 40);
  const rides = [
    anchor,
    sample("endurance", 90, 70),
    threshold("less", 90, 25, 3),
    threshold("more", 90, 50, 5),
    threshold("short", 80, 40),
    threshold("long", 100, 45),
    threshold("twin", 90, 40),
  ];
  for (const [kind, id] of Object.entries({
    Similar: "twin",
    Easier: "less",
    Harder: "more",
    Shorter: "short",
    Longer: "long",
  })) {
    const ids = alternativesFor(rides, anchor, kind).map((w) => w.id);
    assert.equal(ids[0], id);
    assert.ok(!ids.includes("original") && !ids.includes("endurance"));
    if (kind !== "Similar") assert.equal(ids.length, 1);
  }
});

test("“FTP test” looks for the test, not for threshold", () => {
  const focus = (text) => parseQuery(text).branches[0].focus;
  assert.deepEqual(focus("threshold"), [4]);
  assert.deepEqual(focus("ftp intervals"), [4]);
  assert.deepEqual(focus("ftp test"), []);
});

test("alternatives show a workout that the library has twice only once", () => {
  const [anchor, other] = [lib[1], lib[2]]; // Both at threshold
  const copies = [anchor, { ...anchor, id: "copy" }, { ...other, id: "one" }, { ...other, id: "two" }];
  assert.deepEqual(alternativesFor(copies, anchor).map((w) => w.id), ["one"]);
  assert.equal(copyOf(copies[2]), copyOf(copies[3]));
  // The same blocks with another cadence are another workout.
  const [first, ...rest] = anchor.intervals;
  assert.notEqual(copyOf(anchor), copyOf({ ...anchor, intervals: [{ ...first, cadenceTarget: 95 }, ...rest] }));
});

test("the Library shows a workout once, every favorite, and only what the filters allow", () => {
  const row = (id, tss) => ({ id, name: id[0], tss });
  const rows = [row("a1", 30), row("a2", 30), row("b1", 78), row("c1", 35)];
  const list = (more) => listed(rows, { copyOf: (w) => w.name, favorites: [], ranges: {}, ...more }).map((w) => w.id);
  assert.deepEqual(list(), ["a1", "b1", "c1"]);
  assert.deepEqual(list({ favorites: ["a2", "b1"] }), ["a1", "a2", "b1", "c1"]);
  assert.deepEqual(list({ favorites: ["a2", "b1"], onlyFavorites: true }), ["a2", "b1"]);
  assert.deepEqual(list({ favorites: ["b1"], ranges: { tss: { max: 40 } } }), ["a1", "c1"]);
});

test("a level in the search is the workout's level", () => {
  const levels = (text) => searchLibrary(BUILTIN.map(workout), parseQuery(text)).map((w) => w.level);
  const near = levels("level 5");
  assert.ok(near.length && near.every((level) => level >= 4.5 && level <= 5.5), near.join());
  assert.ok(levels("threshold level 4-6").every((level) => level >= 4 && level <= 6));
  assert.ok(levels("under level 3").length > 0);
  assert.equal(describeQuery(parseQuery("sweet spot 90 min level 5")), "Level 4.5–5.5 · Target 90 min · Sweet Spot");
});
test("an endurance ride counts as one", () => {
  for (const w of BUILTIN.map(workout).filter((w) => w.name.startsWith("Endurance"))) assert.equal(kindOf(w), "endurance", w.name);
});
