import { writeFileSync } from "node:fs";
import { trainerTests } from "./trainer-tests.mjs";
import { workout } from "../training.mjs";

const escape = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
for (const row of trainerTests) {
  const ride = workout(row);
  const steps = row.blocks.map(
    ([, seconds, percent, cadence]) =>
      '    <SteadyState Duration="' +
      seconds +
      '" Power="' +
      percent / 100 +
      '" Cadence="' +
      cadence +
      '"/>',
  );
  writeFileSync(
    new URL(row.id + ".zwo", import.meta.url),
    [
      "<workout_file>",
      "  <author>Aero</author>",
      "  <name>" + escape(row.name) + "</name>",
      "  <description>" + escape(row.description) + "</description>",
      "  <sportType>bike</sportType>",
      "  <workout>",
      ...steps,
      "  </workout>",
      "</workout_file>",
      "",
    ].join("\n"),
  );
  console.log(row.id, ride.durationSec, ride.ifVal, ride.tss, ride.level);
}
