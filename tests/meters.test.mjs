import { test } from "node:test";
import assert from "node:assert/strict";
import {
  availableMeter,
  powerSnapshot,
  sensorCsv,
  recordedPower,
  ergReport,
  powerWindow,
} from "../meters.mjs";
import { tcx } from "../training.mjs";

test("slots use a free position and retain simultaneous measurements without exporting secondary watts to TCX", () => {
  const wanted = { power: "crank", powerB: "ant:11:555" };
  assert.equal(availableMeter(wanted), "powerC");
  const s = {
    wanted,
    route: { mode: "match", watts: "powerB" },
    devices: { power: '=SUM(1,2)"', powerB: "Pedals" },
    sources: { watts: "powerB", rpm: "power" },
    raw: {
      power: { watts: 251, rpm: 81 },
      powerB: { watts: 202, rpm: 80 },
      trainer: { watts: 200, rpm: 79 },
    },
    powerAgeMs: { power: 21, powerB: 33, trainer: 67 },
  };
  const first = powerSnapshot(s, { command: 198, phase: "steady" });
  assert.equal(first.meter, 202);
  delete s.raw.power;
  delete s.devices.power;
  const second = powerSnapshot(s, { command: 198 });
  assert.equal(second.meters.power.watts, null);
  assert.equal(second.meters.powerB.watts, 202);
  const samples = [first, second].map((r, i) => [
    1000 + i * 1000,
    202,
    150,
    81,
    27,
    200,
    100,
    r,
  ]);
  const csv = sensorCsv(samples);
  assert.match(csv, /meter_a_w.*meter_b_w/);
  assert.match(csv, /"'=SUM\(1,2\)"""/);
  assert.match(csv, /251,81,21,"Pedals","ANT\+",202,80,33/);
  assert.match(csv, /"BLE",,,,"Pedals"/);
  assert.doesNotMatch(csv, /ant:11|555|crank/);
  const xml = tcx({ samples, start: 0, rpe: 5 });
  assert.match(xml, /<Watts>202<\/Watts>/);
  assert.doesNotMatch(xml, /251|Pedals|SUM/);
});

test("old recordings still export, preserving actual zero and missing readings", () => {
  const csv = sensorCsv([
    [0, 0, null, 0],
    [
      1000,
      0,
      null,
      0,
      null,
      150,
      100,
      { meter: 0, trainer: 150, meterAgeMs: 0 },
    ],
  ]);
  assert.match(csv, /meter_a_age_ms/);
  assert.match(csv, /,0,,0\r\n$/);
  assert.doesNotMatch(csv, /undefined|null/);
});

test("rolling averages stop at pauses, gaps and target changes", () => {
  const seq = Array.from({ length: 11 }, (_, i) => [
    i,
    100 + i,
    null,
    null,
    null,
    150,
  ]);
  assert.equal(powerWindow(seq, 0, 150).means[10], 106);
  assert.equal(powerWindow(seq, 10, 150).count, 1);
  assert.equal(powerWindow(seq, 0, 200).count, 0);
  seq[8][1] = null;
  assert.equal(powerWindow(seq, 0, 150).count, 2);
});

test("primary watts use the selected time-weighted mean and preserve raw arrivals", () => {
  const data = {
    route: { mode: "match", sensitivity: "smooth", watts: "powerB" },
    sources: { watts: "powerB" },
    watts: 225,
    raw: { powerB: { watts: 225 }, trainer: { watts: 200 } },
    powerAgeMs: { trainer: 800, powerB: 15 },
    powerFrame: {
      durationMs: 1001,
      powerB: {
        mean: 188.6,
        events: [
          [-500, 150],
          [-15, 225],
        ],
      },
      trainer: { mean: 200, events: [[-800, 200]] },
    },
  };
  const d = powerSnapshot(
    data,
    { command: 198, phase: "adjusting", pair: [200, 211, 900] },
    true,
  );
  assert.equal(recordedPower(data), 189);
  assert.equal(d.meter, 225);
  assert.equal(d.segmentStart, true);
  const csv = sensorCsv([[1000, 189, null, 93, null, 200, 100, d]]);
  assert.match(csv, /meter_b_mean_w,meter_b_events_ms_w/);
  assert.match(
    csv,
    /"smooth",1,-2,-785,1001,200,211,900,200,"\[\[-800,200\]\]",188.6,"\[\[-500,150\],\[-15,225\]\]"/,
  );
  assert.equal(recordedPower({ ...data, watts: null }), null);
  assert.equal(recordedPower({ ...data, powerFrame: null }), 225);
  data.powerFrame.powerB.mean = 0;
  assert.equal(recordedPower(data), 0);
});

test("ERG report separates pauses, skips transitions, counts corrections and excludes gaps", () => {
  const samples = Array.from({ length: 40 }, (_, i) => [
    i * 1000,
    i === 27 ? null : i < 6 ? 300 : i < 16 ? 210 : 180,
    null,
    i === 8 ? 101 : 90,
    null,
    200,
    100,
    {
      mode: "match",
      sensitivity: "balanced",
      powerSource: "power",
      trainerAgeMs: 700,
      meterAgeMs: 400,
      command: i < 10 ? 200 : 198,
      segmentStart: i === 16,
    },
  ]);
  const [header, first, second] = ergReport(samples).trim().split("\r\n");
  assert.equal(header.split(",").length, 19);
  assert.equal(
    first,
    '1,16,"match","balanced","power",200,11,10,210,100,10,10,10,100,1,2,300,2,0',
  );
  assert.equal(
    second,
    '17,24,"match","balanced","power",200,,17,180,0,20,20,20,0,0,2,300,0,1',
  );
  samples[32][7].powerSource = "powerB";
  assert.equal(ergReport(samples).trim().split("\r\n").length, 5);
  assert.equal(
    ergReport([[0, 77]])
      .trim()
      .split("\r\n").length,
    1,
  );
});
