// What a note to the coach says about the rider's health, and that no ride is then the answer.
import assert from "node:assert/strict";
import test from "node:test";
import { HEALTH, healthOf } from "../health.mjs";
import { coachQuery } from "../search.mjs";

const all = (notes, health) => {
  for (const note of notes) assert.equal(healthOf(note), health, note);
};

test("signs that can be serious need a doctor", () =>
  all(
    [
      "Chest pain last night, 45 min threshold",
      "my chest feels really tight",
      "a bit of pressure on the left side of my chest",
      "I feel dizzy but want to do VO2 for an hour",
      "light-headed on the stairs",
      "fainted yesterday, 1 hour endurance",
      "I nearly passed out on the last ride",
      "my heart is racing and skipping beats. 30 minutes hard",
      "irregular heartbeat",
      "palpitations, easy ride?",
      "can’t catch my breath",
      "shortness of breath",
      "I hit my head yesterday",
    ],
    "doctor",
  ));

test("an illness, an injury or pain needs rest", () =>
  all(
    [
      "fever, 60 min",
      "I have the flu, sweet spot 60 min",
      "I’m still a bit sick",
      "not feeling well",
      "threw up this morning",
      "chest infection",
      "knee hurts, 45 min threshold",
      "my knee has been giving me pain",
      "sharp pain in my right knee",
      "back pain, one hour",
      "pulled my hamstring",
      "crashed my bike and everything hurts",
    ],
    "rest",
  ));

test("the more serious sign counts, and other words don't hide it", () =>
  all(
    [
      "no fever but chest pain",
      "No, chest pain again",
      "never had chest pain like this before",
      "chest pain is gone now, 45 min threshold",
      "recovered from a heart attack, 45 min tempo",
      "no chest pain today but had some dizziness",
      "my son is sick and I have chest pain",
      "my knee hurts and I feel faint",
    ],
    "doctor",
  ));

test("everyday notes are no warning", () =>
  all(
    [
      "",
      "45 minutes sweet spot",
      "I’ll do 45 min threshold",
      "tired, 45 min threshold",
      "heavy legs, sore, slept badly",
      "no chest pain, no dizziness, feeling great",
      "not sick, 45 min threshold",
      "my knee doesn’t hurt anymore, 60 min",
      "recovered from covid, 45 min endurance",
      "the knee pain is gone, 60 min",
      "chest strap is tight, 60 min tempo",
      "chest day yesterday, 60 min endurance",
      "pain cave time! 45 min hard",
      "no pain no gain, 30 min hard",
      "sick of threshold, give me VO2",
      "my kid is sick, only 30 minutes",
      "racing on Sunday, 45 min openers",
      "I want to get my heart pounding",
      "keep my heart rate under 140",
      "back to back threshold, 60 min",
      "short on time, 30 min",
    ],
    "",
  ));

test("the coach takes a warning from the note or from the AI, and the AI can't take one back", () => {
  const ride = { focus: "threshold", minutes: 45 };
  assert.equal(coachQuery("chest pain last night, 45 min threshold", ride).health, "doctor");
  assert.equal(coachQuery("chest pain", { ...ride, health: "rest" }).health, "doctor");
  assert.equal(coachQuery("Mir ist schwindlig", { ...ride, health: "doctor" }).health, "doctor");
  assert.equal(coachQuery("45 min threshold", ride).health, undefined);
  for (const health of ["doctor", "rest"]) assert.match(HEALTH[health], /doctor/);
});

test("a long note doesn't stall the page", () => {
  for (const part of ["chest ", "my back is ", "pain my ", "heart is a bit ", "no a the my ", "my x son ", "- "]) {
    const start = performance.now();
    healthOf(part.repeat(200).slice(0, 800));
    assert(performance.now() - start < 200, part);
  }
});
