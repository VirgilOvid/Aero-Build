// Version 1 of an equipment assessment family. The comparison block is
// identical across durations. Add full sets only, never squeeze recovery.
const block = (name, seconds, percent, rpm = 85) => [
  name,
  seconds,
  percent,
  String(rpm),
];
const repeat = (n, ...steps) => Array.from({ length: n }, () => steps).flat();
const common = [
  ...[45, 52, 60, 68].map((p) => block("Warm up", 60, p)),
  block("Baseline", 120, 75),
  block("Reset", 60, 52),
  ...repeat(3, block("Step", 30, 105), block("Recover", 30, 55)),
  block("Settle", 120, 82),
  block("Reset", 60, 55),
];
const sustained = [
  ...repeat(2, block("Hold", 180, 85), block("Recover", 90, 55)),
  ...repeat(3, block("Short step", 15, 110), block("Recover", 45, 50)),
  block("Endurance", 180, 70),
];
const cadence = [
  ...[80, 90, 80].map((rpm) => block("Constant power", 120, 78, rpm)),
  block("Reset", 120, 55),
  ...repeat(4, block("Rise", 45, 92), block("Ease", 45, 62)),
  block("Reset", 60, 55),
];
const cooldown = [block("Cool down", 60, 50), block("Cool down", 60, 40)];
const extensions = [
  [15, [], "Check baseline power and three 30-second steps."],
  [30, sustained, "Adds two steady three-minute holds and three short pulses."],
  [
    45,
    [...sustained, ...cadence],
    "Adds constant-power cadence changes and four longer transitions.",
  ],
];
export const trainerTests = extensions.map(([minutes, extra, objective]) => ({
  id: "TEST-ERG-" + String(minutes).padStart(4, "0"),
  family: "TEST-ERG",
  revision: 1,
  // Provisional equipment-test scale. Extra work raises the family level.
  level: { 15: 2, 30: 2.5, 45: 3 }[minutes],
  source: "Trainer tests",
  isTrainerTest: true,
  name: "Trainer Check " + minutes,
  description:
    objective +
    " Stay seated in one gear. Follow the cadence cues, avoid sprints and compare the same workout in each mode.",
  tags: ["trainer check", "assessment", "PowerMatch", "ERG"],
  blocks: [...common, ...extra, ...cooldown],
}));
