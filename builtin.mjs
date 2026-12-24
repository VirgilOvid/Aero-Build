const mkIntervals = (warmup, sets, cooldown) => [
  ...warmup,
  ...sets,
  ...cooldown,
];

export const BUILTIN = [
  {
    id: "w-vo2-apex",
    name: "Apex VO2 Bursts",
    durationMin: 60,
    tss: 78,
    ifVal: 0.88,
    zone: 5,
    tags: ["VO2max", "Build", "Attack"],
    description:
      "Five 4-minute VO2max climbs at 114% FTP with full 3-minute recoveries to expand aerobic ceiling.",
    intervals: mkIntervals(
      [
        {
          name: "Warmup Spin",
          durationSec: 360,
          pctFtp: 55,
          zone: 1,
          cadenceTarget: "85-95",
        },
        {
          name: "Tempo Opener",
          durationSec: 240,
          pctFtp: 78,
          zone: 3,
          cadenceTarget: "90-95",
        },
        {
          name: "Easy Settle",
          durationSec: 180,
          pctFtp: 55,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
      Array.from({ length: 5 }).flatMap((_, i) => [
        {
          name: `VO2 Effort ${i + 1}`,
          durationSec: 240,
          pctFtp: 114,
          zone: 5,
          cadenceTarget: "95-105",
        },
        {
          name: `Recovery ${i + 1}`,
          durationSec: 180,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "80-90",
        },
      ]),
      [
        {
          name: "Cooldown Flush",
          durationSec: 720,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-vo2-micro",
    name: "Micro-Bursts 30/30",
    durationMin: 45,
    tss: 62,
    ifVal: 0.91,
    zone: 5,
    tags: ["VO2max", "Short", "Race"],
    description:
      "Two blocks of 8x 30s at 120% FTP / 30s float at 58% FTP. High time near VO2max without heavy leg burn.",
    intervals: mkIntervals(
      [
        {
          name: "Warmup",
          durationSec: 360,
          pctFtp: 58,
          zone: 2,
          cadenceTarget: "88-95",
        },
        {
          name: "Primer",
          durationSec: 120,
          pctFtp: 88,
          zone: 3,
          cadenceTarget: "92-98",
        },
        {
          name: "Easy",
          durationSec: 120,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
      [
        ...Array.from({ length: 8 }).flatMap((_, i) => [
          {
            name: `Set 1 Burst ${i + 1}`,
            durationSec: 30,
            pctFtp: 120,
            zone: 5,
            cadenceTarget: "98-108",
          },
          {
            name: "Float",
            durationSec: 30,
            pctFtp: 58,
            zone: 2,
            cadenceTarget: "85-92",
          },
        ]),
        {
          name: "Set Recovery",
          durationSec: 300,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "80-88",
        },
        ...Array.from({ length: 8 }).flatMap((_, i) => [
          {
            name: `Set 2 Burst ${i + 1}`,
            durationSec: 30,
            pctFtp: 120,
            zone: 5,
            cadenceTarget: "98-108",
          },
          {
            name: "Float",
            durationSec: 30,
            pctFtp: 58,
            zone: 2,
            cadenceTarget: "85-92",
          },
        ]),
      ],
      [
        {
          name: "Cooldown",
          durationSec: 360,
          pctFtp: 48,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-thresh-ou",
    name: "Over-Under Threshold Prep",
    durationMin: 60,
    tss: 76,
    ifVal: 0.87,
    zone: 4,
    tags: ["Threshold", "Lactate Clearance"],
    description:
      "Three 10-minute alternating sets (2m at 95% / 1m at 105% FTP) to train lactate shuttling at speed.",
    intervals: mkIntervals(
      [
        {
          name: "Warmup",
          durationSec: 420,
          pctFtp: 56,
          zone: 2,
          cadenceTarget: "85-92",
        },
        {
          name: "Build",
          durationSec: 180,
          pctFtp: 82,
          zone: 3,
          cadenceTarget: "90-95",
        },
        {
          name: "Reset",
          durationSec: 120,
          pctFtp: 55,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
      Array.from({ length: 3 }).flatMap((_, s) => [
        {
          name: `S${s + 1} Under`,
          durationSec: 120,
          pctFtp: 95,
          zone: 4,
          cadenceTarget: "90-95",
        },
        {
          name: `S${s + 1} Over`,
          durationSec: 60,
          pctFtp: 105,
          zone: 4,
          cadenceTarget: "92-98",
        },
        {
          name: `S${s + 1} Under`,
          durationSec: 120,
          pctFtp: 95,
          zone: 4,
          cadenceTarget: "90-95",
        },
        {
          name: `S${s + 1} Over`,
          durationSec: 60,
          pctFtp: 105,
          zone: 4,
          cadenceTarget: "92-98",
        },
        {
          name: `S${s + 1} Under`,
          durationSec: 120,
          pctFtp: 95,
          zone: 4,
          cadenceTarget: "90-95",
        },
        {
          name: `S${s + 1} Over`,
          durationSec: 60,
          pctFtp: 105,
          zone: 4,
          cadenceTarget: "92-98",
        },
        {
          name: `S${s + 1} Recovery`,
          durationSec: 240,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "82-88",
        },
      ]),
      [
        {
          name: "Cooldown",
          durationSec: 540,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-thresh-2x20",
    name: "Classic 2x20 FTP Cruise",
    durationMin: 60,
    tss: 81,
    ifVal: 0.9,
    zone: 4,
    tags: ["Threshold", "TT", "Sustained"],
    description:
      "The gold-standard sustained threshold test: two 20-minute blocks locked at 98% FTP.",
    intervals: mkIntervals(
      [
        {
          name: "Warmup",
          durationSec: 420,
          pctFtp: 60,
          zone: 2,
          cadenceTarget: "88-94",
        },
        {
          name: "Easy",
          durationSec: 120,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
      [
        {
          name: "Threshold Block 1",
          durationSec: 1200,
          pctFtp: 98,
          zone: 4,
          cadenceTarget: "88-95",
        },
        {
          name: "Mid Recovery",
          durationSec: 360,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "80-88",
        },
        {
          name: "Threshold Block 2",
          durationSec: 1200,
          pctFtp: 98,
          zone: 4,
          cadenceTarget: "88-95",
        },
      ],
      [
        {
          name: "Cooldown",
          durationSec: 300,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-ss-3x12",
    name: "Sweet Spot 3x12 Builder",
    durationMin: 60,
    tss: 72,
    ifVal: 0.85,
    zone: 3,
    tags: ["Sweet Spot", "Base", "Efficient"],
    description:
      "High aerobic stimulus per minute with three 12-minute efforts at 88–90% FTP.",
    intervals: mkIntervals(
      [
        {
          name: "Warmup",
          durationSec: 420,
          pctFtp: 58,
          zone: 2,
          cadenceTarget: "88-94",
        },
      ],
      Array.from({ length: 3 }).flatMap((_, i) => [
        {
          name: `Sweet Spot ${i + 1}`,
          durationSec: 720,
          pctFtp: 89,
          zone: 3,
          cadenceTarget: "88-95",
        },
        {
          name: `Recovery ${i + 1}`,
          durationSec: 240,
          pctFtp: 55,
          zone: 1,
          cadenceTarget: "82-88",
        },
      ]),
      [
        {
          name: "Cooldown",
          durationSec: 300,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-ss-short",
    name: "Express Sweet Spot 2x12",
    durationMin: 45,
    tss: 55,
    ifVal: 0.86,
    zone: 3,
    tags: ["Sweet Spot", "Short", "Busy Day"],
    description:
      "Time-crunched 45-minute aerobic engine session with two focused 12-minute sweet spot intervals.",
    intervals: mkIntervals(
      [
        {
          name: "Quick Warmup",
          durationSec: 360,
          pctFtp: 62,
          zone: 2,
          cadenceTarget: "88-94",
        },
      ],
      [
        {
          name: "Sweet Spot 1",
          durationSec: 720,
          pctFtp: 88,
          zone: 3,
          cadenceTarget: "88-95",
        },
        {
          name: "Recovery",
          durationSec: 240,
          pctFtp: 54,
          zone: 1,
          cadenceTarget: "82-88",
        },
        {
          name: "Sweet Spot 2",
          durationSec: 720,
          pctFtp: 90,
          zone: 3,
          cadenceTarget: "88-95",
        },
      ],
      [
        {
          name: "Cooldown",
          durationSec: 300,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-z2-base-60",
    name: "Zone 2 Aerobic Base",
    durationMin: 60,
    tss: 49,
    ifVal: 0.7,
    zone: 2,
    tags: ["Endurance", "Base", "Fat Oxidation"],
    description:
      "Steady mitochondrial endurance cruise alternating gentle 68% and 73% FTP blocks.",
    intervals: [
      {
        name: "Easy Roll-In",
        durationSec: 360,
        pctFtp: 55,
        zone: 1,
        cadenceTarget: "85-92",
      },
      {
        name: "Endurance Low",
        durationSec: 900,
        pctFtp: 68,
        zone: 2,
        cadenceTarget: "86-92",
      },
      {
        name: "Endurance High",
        durationSec: 900,
        pctFtp: 73,
        zone: 2,
        cadenceTarget: "88-94",
      },
      {
        name: "Endurance Low",
        durationSec: 900,
        pctFtp: 68,
        zone: 2,
        cadenceTarget: "86-92",
      },
      {
        name: "Cooldown",
        durationSec: 540,
        pctFtp: 52,
        zone: 1,
        cadenceTarget: "84-90",
      },
    ],
  },
  {
    id: "w-z2-flush-45",
    name: "Aerobic Flush 45",
    durationMin: 45,
    tss: 34,
    ifVal: 0.67,
    zone: 2,
    tags: ["Endurance", "Recovery", "Low Stress"],
    description:
      "Low-strain 45-minute Zone 2 spin designed to keep momentum on heavy legs or short sleep.",
    intervals: [
      {
        name: "Gentle Spin",
        durationSec: 300,
        pctFtp: 52,
        zone: 1,
        cadenceTarget: "85-92",
      },
      {
        name: "Steady Z2",
        durationSec: 1200,
        pctFtp: 66,
        zone: 2,
        cadenceTarget: "86-92",
      },
      {
        name: "Z2 Cadence Focus",
        durationSec: 900,
        pctFtp: 70,
        zone: 2,
        cadenceTarget: "90-96",
      },
      {
        name: "Cooldown",
        durationSec: 300,
        pctFtp: 50,
        zone: 1,
        cadenceTarget: "84-90",
      },
    ],
  },
  {
    id: "w-z2-long-90",
    name: "Endurance Long Foundation",
    durationMin: 90,
    tss: 74,
    ifVal: 0.7,
    zone: 2,
    tags: ["Endurance", "Long", "Base"],
    description:
      "Classic 90-minute winter endurance block with subtle cadence surges to keep muscles fresh.",
    intervals: [
      {
        name: "Warmup",
        durationSec: 600,
        pctFtp: 58,
        zone: 2,
        cadenceTarget: "85-92",
      },
      {
        name: "Base Block 1",
        durationSec: 1500,
        pctFtp: 69,
        zone: 2,
        cadenceTarget: "86-92",
      },
      {
        name: "Mid Tempo Touch",
        durationSec: 600,
        pctFtp: 76,
        zone: 3,
        cadenceTarget: "90-95",
      },
      {
        name: "Base Block 2",
        durationSec: 1500,
        pctFtp: 70,
        zone: 2,
        cadenceTarget: "86-92",
      },
      {
        name: "Base Block 3",
        durationSec: 900,
        pctFtp: 67,
        zone: 2,
        cadenceTarget: "85-90",
      },
      {
        name: "Cooldown",
        durationSec: 300,
        pctFtp: 50,
        zone: 1,
        cadenceTarget: "84-90",
      },
    ],
  },
  {
    id: "w-z1-rec-30",
    name: "Active Recovery Spin",
    durationMin: 30,
    tss: 15,
    ifVal: 0.52,
    zone: 1,
    tags: ["Recovery", "Short", "Flush"],
    description:
      "Ultra-light 30-minute blood-flow spin strictly capped at 54% FTP for recovery days.",
    intervals: [
      {
        name: "Easy Start",
        durationSec: 300,
        pctFtp: 46,
        zone: 1,
        cadenceTarget: "85-92",
      },
      {
        name: "Recovery Flow",
        durationSec: 1200,
        pctFtp: 53,
        zone: 1,
        cadenceTarget: "88-94",
      },
      {
        name: "Easy Finish",
        durationSec: 300,
        pctFtp: 45,
        zone: 1,
        cadenceTarget: "84-90",
      },
    ],
  },
  {
    id: "w-z1-rec-45",
    name: "Restorative Leg Opener",
    durationMin: 45,
    tss: 24,
    ifVal: 0.56,
    zone: 1,
    tags: ["Recovery", "Pre-Race", "Flush"],
    description:
      "Easy Zone 1 riding with three brief 15-second high-cadence spin-ups to clear sluggishness.",
    intervals: [
      {
        name: "Easy Spin",
        durationSec: 900,
        pctFtp: 52,
        zone: 1,
        cadenceTarget: "86-92",
      },
      {
        name: "Opener 1",
        durationSec: 30,
        pctFtp: 95,
        zone: 4,
        cadenceTarget: "105-115",
      },
      {
        name: "Easy",
        durationSec: 300,
        pctFtp: 50,
        zone: 1,
        cadenceTarget: "85-90",
      },
      {
        name: "Opener 2",
        durationSec: 30,
        pctFtp: 100,
        zone: 4,
        cadenceTarget: "105-115",
      },
      {
        name: "Easy",
        durationSec: 300,
        pctFtp: 50,
        zone: 1,
        cadenceTarget: "85-90",
      },
      {
        name: "Opener 3",
        durationSec: 30,
        pctFtp: 105,
        zone: 4,
        cadenceTarget: "105-115",
      },
      {
        name: "Easy Cooldown",
        durationSec: 1110,
        pctFtp: 50,
        zone: 1,
        cadenceTarget: "85-90",
      },
    ],
  },
  {
    id: "w-z3-tempo-75",
    name: "Tempo Sustained Climb",
    durationMin: 75,
    tss: 79,
    ifVal: 0.79,
    zone: 3,
    tags: ["Tempo", "Climbing", "Base"],
    description:
      "Two 22-minute steady tempo climbs at 82% FTP simulating sustained alpine ascents.",
    intervals: mkIntervals(
      [
        {
          name: "Warmup",
          durationSec: 600,
          pctFtp: 60,
          zone: 2,
          cadenceTarget: "86-92",
        },
      ],
      [
        {
          name: "Climb 1",
          durationSec: 1320,
          pctFtp: 82,
          zone: 3,
          cadenceTarget: "78-85",
        },
        {
          name: "Descent Spin",
          durationSec: 480,
          pctFtp: 55,
          zone: 1,
          cadenceTarget: "85-92",
        },
        {
          name: "Climb 2",
          durationSec: 1320,
          pctFtp: 84,
          zone: 3,
          cadenceTarget: "78-85",
        },
      ],
      [
        {
          name: "Cooldown",
          durationSec: 780,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-z4-short-30",
    name: "Threshold 3x5 Express",
    durationMin: 30,
    tss: 39,
    ifVal: 0.88,
    zone: 4,
    tags: ["Threshold", "Short", "Lunch Ride"],
    description:
      "Ultra-efficient 30-minute threshold maintenance session when time is tight.",
    intervals: mkIntervals(
      [
        {
          name: "Fast Warmup",
          durationSec: 300,
          pctFtp: 65,
          zone: 2,
          cadenceTarget: "88-95",
        },
      ],
      Array.from({ length: 3 }).flatMap((_, i) => [
        {
          name: `Threshold ${i + 1}`,
          durationSec: 300,
          pctFtp: 98,
          zone: 4,
          cadenceTarget: "90-96",
        },
        {
          name: "Recovery",
          durationSec: 120,
          pctFtp: 54,
          zone: 1,
          cadenceTarget: "82-88",
        },
      ]),
      [
        {
          name: "Cooldown",
          durationSec: 240,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-z5-ronnestad",
    name: "Ronnestad 30/15s",
    durationMin: 60,
    tss: 84,
    ifVal: 0.92,
    zone: 5,
    tags: ["VO2max", "Science", "Race"],
    description:
      "Research-proven 3 sets of 10x (30s @ 118% / 15s @ 55%) maximizing time spent above 90% VO2max.",
    intervals: mkIntervals(
      [
        {
          name: "Warmup",
          durationSec: 420,
          pctFtp: 58,
          zone: 2,
          cadenceTarget: "88-94",
        },
        {
          name: "Opener",
          durationSec: 120,
          pctFtp: 88,
          zone: 3,
          cadenceTarget: "92-98",
        },
        {
          name: "Easy",
          durationSec: 120,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
      Array.from({ length: 3 }).flatMap((_, s) => [
        ...Array.from({ length: 10 }).flatMap((__, i) => [
          {
            name: `S${s + 1} On ${i + 1}`,
            durationSec: 30,
            pctFtp: 118,
            zone: 5,
            cadenceTarget: "95-105",
          },
          {
            name: "Off",
            durationSec: 15,
            pctFtp: 55,
            zone: 1,
            cadenceTarget: "85-90",
          },
        ]),
        {
          name: `Set ${s + 1} Rest`,
          durationSec: 300,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "80-88",
        },
      ]),
      [
        {
          name: "Cooldown",
          durationSec: 450,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-z6-anaerobic",
    name: "Anaerobic 1-Min Punches",
    durationMin: 50,
    tss: 68,
    ifVal: 0.9,
    zone: 6,
    tags: ["Anaerobic", "Criterium", "Attack"],
    description:
      "Eight 1-minute attacks at 132% FTP with 3-minute recoveries to build breakaway punch.",
    intervals: mkIntervals(
      [
        {
          name: "Warmup",
          durationSec: 420,
          pctFtp: 58,
          zone: 2,
          cadenceTarget: "88-94",
        },
        {
          name: "Tempo Wakeup",
          durationSec: 180,
          pctFtp: 84,
          zone: 3,
          cadenceTarget: "90-96",
        },
      ],
      Array.from({ length: 8 }).flatMap((_, i) => [
        {
          name: `Punch ${i + 1}`,
          durationSec: 60,
          pctFtp: 132,
          zone: 6,
          cadenceTarget: "98-110",
        },
        {
          name: `Recovery ${i + 1}`,
          durationSec: 180,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "80-88",
        },
      ]),
      [
        {
          name: "Cooldown",
          durationSec: 480,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-z7-sprint",
    name: "Neuromuscular Sprint Lab",
    durationMin: 45,
    tss: 54,
    ifVal: 0.85,
    zone: 7,
    tags: ["Sprint", "Neuromuscular", "Short"],
    description:
      "Six all-out 15-second sprints at 175% FTP separated by full 4-minute recoveries for peak torque.",
    intervals: mkIntervals(
      [
        {
          name: "Warmup",
          durationSec: 600,
          pctFtp: 60,
          zone: 2,
          cadenceTarget: "88-95",
        },
      ],
      Array.from({ length: 6 }).flatMap((_, i) => [
        {
          name: `Sprint ${i + 1}`,
          durationSec: 15,
          pctFtp: 175,
          zone: 7,
          cadenceTarget: "110-125",
        },
        {
          name: `Full Recovery ${i + 1}`,
          durationSec: 225,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "82-88",
        },
      ]),
      [
        {
          name: "Cooldown",
          durationSec: 660,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-ss-long-90",
    name: "Gran Fondo Sweet Spot 4x15",
    durationMin: 90,
    tss: 112,
    ifVal: 0.86,
    zone: 3,
    tags: ["Sweet Spot", "Long", "Fondo"],
    description:
      "Four 15-minute sweet spot intervals at 88% FTP building deep fatigue resistance.",
    intervals: mkIntervals(
      [
        {
          name: "Warmup",
          durationSec: 600,
          pctFtp: 58,
          zone: 2,
          cadenceTarget: "86-92",
        },
      ],
      Array.from({ length: 4 }).flatMap((_, i) => [
        {
          name: `Sweet Spot ${i + 1}`,
          durationSec: 900,
          pctFtp: 88,
          zone: 3,
          cadenceTarget: "88-94",
        },
        {
          name: `Recovery ${i + 1}`,
          durationSec: 240,
          pctFtp: 55,
          zone: 1,
          cadenceTarget: "82-88",
        },
      ]),
      [
        {
          name: "Cooldown",
          durationSec: 240,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-z4-pyramid",
    name: "Threshold Pyramid",
    durationMin: 60,
    tss: 77,
    ifVal: 0.88,
    zone: 4,
    tags: ["Threshold", "Mental Focus"],
    description:
      "Ascending and descending threshold ladder (4m-6m-8m-6m-4m at 97–102% FTP) to keep focus locked in.",
    intervals: mkIntervals(
      [
        {
          name: "Warmup",
          durationSec: 420,
          pctFtp: 60,
          zone: 2,
          cadenceTarget: "88-94",
        },
      ],
      [
        {
          name: "Step 4m",
          durationSec: 240,
          pctFtp: 100,
          zone: 4,
          cadenceTarget: "90-95",
        },
        {
          name: "Rest",
          durationSec: 120,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "82-88",
        },
        {
          name: "Step 6m",
          durationSec: 360,
          pctFtp: 98,
          zone: 4,
          cadenceTarget: "90-95",
        },
        {
          name: "Rest",
          durationSec: 180,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "82-88",
        },
        {
          name: "Peak 8m",
          durationSec: 480,
          pctFtp: 96,
          zone: 4,
          cadenceTarget: "88-94",
        },
        {
          name: "Rest",
          durationSec: 180,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "82-88",
        },
        {
          name: "Step 6m",
          durationSec: 360,
          pctFtp: 98,
          zone: 4,
          cadenceTarget: "90-95",
        },
        {
          name: "Rest",
          durationSec: 120,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "82-88",
        },
        {
          name: "Finish 4m",
          durationSec: 240,
          pctFtp: 102,
          zone: 4,
          cadenceTarget: "92-98",
        },
      ],
      [
        {
          name: "Cooldown",
          durationSec: 900,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-z6-crit",
    name: "Criterium Corner Surges",
    durationMin: 60,
    tss: 82,
    ifVal: 0.91,
    zone: 6,
    tags: ["Anaerobic", "Criterium", "Threshold"],
    description:
      "Alternating 20-second 140% corner sprints straight into 2-minute 92% threshold settles.",
    intervals: mkIntervals(
      [
        {
          name: "Warmup",
          durationSec: 480,
          pctFtp: 58,
          zone: 2,
          cadenceTarget: "88-94",
        },
      ],
      Array.from({ length: 3 }).flatMap((_, s) => [
        ...Array.from({ length: 4 }).flatMap((__, i) => [
          {
            name: `Corner Surge ${i + 1}`,
            durationSec: 20,
            pctFtp: 140,
            zone: 6,
            cadenceTarget: "100-112",
          },
          {
            name: "Hold Wheel",
            durationSec: 120,
            pctFtp: 92,
            zone: 4,
            cadenceTarget: "90-96",
          },
        ]),
        {
          name: `Lap Rest ${s + 1}`,
          durationSec: 300,
          pctFtp: 52,
          zone: 1,
          cadenceTarget: "82-88",
        },
      ]),
      [
        {
          name: "Cooldown",
          durationSec: 540,
          pctFtp: 50,
          zone: 1,
          cadenceTarget: "85-90",
        },
      ],
    ),
  },
  {
    id: "w-z2-cadence",
    name: "Endurance Cadence Drills",
    durationMin: 45,
    tss: 37,
    ifVal: 0.7,
    zone: 2,
    tags: ["Endurance", "Technique", "Short"],
    description:
      "Aerobic base spin alternating low-torque high-RPM drills with smooth climbing cadence.",
    intervals: [
      {
        name: "Warmup",
        durationSec: 360,
        pctFtp: 55,
        zone: 1,
        cadenceTarget: "85-92",
      },
      {
        name: "High Spin 1",
        durationSec: 420,
        pctFtp: 68,
        zone: 2,
        cadenceTarget: "100-105",
      },
      {
        name: "Low Torque 1",
        durationSec: 420,
        pctFtp: 72,
        zone: 2,
        cadenceTarget: "70-75",
      },
      {
        name: "High Spin 2",
        durationSec: 420,
        pctFtp: 68,
        zone: 2,
        cadenceTarget: "100-105",
      },
      {
        name: "Low Torque 2",
        durationSec: 420,
        pctFtp: 72,
        zone: 2,
        cadenceTarget: "70-75",
      },
      {
        name: "Smooth Finish",
        durationSec: 360,
        pctFtp: 65,
        zone: 2,
        cadenceTarget: "88-94",
      },
      {
        name: "Cooldown",
        durationSec: 300,
        pctFtp: 50,
        zone: 1,
        cadenceTarget: "85-90",
      },
    ],
  },
  // ==========================================================================
  // Stepped Progression Workouts (v0.4.0 Plan Builder Seed Expansion)
  // ==========================================================================
  {
    id: "w-z2-intro-30",
    name: "Easy Endurance 30",
    tags: ["Endurance", "Beginner", "Short"],
    description:
      "Approachable 30-minute Zone 2 aerobic foundation for beginners or busy weekday slots.",
    intervals: [
      { name: "Warmup", durationSec: 300, pctFtp: 52, zone: 1, cadenceTarget: "85-92" },
      { name: "Steady Z2", durationSec: 1200, pctFtp: 65, zone: 2, cadenceTarget: "86-92" },
      { name: "Cooldown", durationSec: 300, pctFtp: 50, zone: 1, cadenceTarget: "84-90" },
    ],
  },
  {
    id: "w-z2-long-120",
    name: "Century Endurance 120",
    tags: ["Endurance", "Long", "Base"],
    description:
      "Two-hour steady aerobic durability ride building fat oxidation and late-ride efficiency.",
    intervals: [
      { name: "Warmup", durationSec: 600, pctFtp: 56, zone: 2, cadenceTarget: "85-92" },
      { name: "Endurance 1", durationSec: 1800, pctFtp: 68, zone: 2, cadenceTarget: "86-92" },
      { name: "Endurance 2", durationSec: 1800, pctFtp: 72, zone: 2, cadenceTarget: "88-94" },
      { name: "Endurance 3", durationSec: 1800, pctFtp: 70, zone: 2, cadenceTarget: "86-92" },
      { name: "Endurance 4", durationSec: 900, pctFtp: 66, zone: 2, cadenceTarget: "85-90" },
      { name: "Cooldown", durationSec: 300, pctFtp: 50, zone: 1, cadenceTarget: "84-90" },
    ],
  },
  {
    id: "w-z3-tempo-45",
    name: "Tempo Intro 2x12",
    tags: ["Tempo", "Base", "Short"],
    description:
      "Two controlled 12-minute aerobic tempo blocks at 80% FTP to introduce sustained pressure.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 360, pctFtp: 58, zone: 2, cadenceTarget: "86-92" }],
      [
        { name: "Tempo 1", durationSec: 720, pctFtp: 80, zone: 3, cadenceTarget: "88-94" },
        { name: "Recovery", durationSec: 240, pctFtp: 55, zone: 1, cadenceTarget: "84-90" },
        { name: "Tempo 2", durationSec: 720, pctFtp: 82, zone: 3, cadenceTarget: "88-94" },
      ],
      [{ name: "Cooldown", durationSec: 660, pctFtp: 52, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-z3-tempo-60",
    name: "Tempo Cruise 3x12",
    tags: ["Tempo", "Base", "Endurance"],
    description:
      "Three 12-minute tempo blocks at 83% FTP for muscular endurance and tri/gravel pacing.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 420, pctFtp: 58, zone: 2, cadenceTarget: "86-92" }],
      Array.from({ length: 3 }).flatMap((_, i) => [
        { name: `Tempo ${i + 1}`, durationSec: 720, pctFtp: 83, zone: 3, cadenceTarget: "88-94" },
        { name: "Recovery", durationSec: 180, pctFtp: 55, zone: 1, cadenceTarget: "84-90" },
      ]),
      [{ name: "Cooldown", durationSec: 480, pctFtp: 50, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-ss-intro-45",
    name: "Sweet Spot Intro 3x6",
    tags: ["Sweet Spot", "Beginner", "Base"],
    description:
      "Entry-level Sweet Spot progression: three manageable 6-minute efforts at 88% FTP.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 420, pctFtp: 58, zone: 2, cadenceTarget: "86-92" }],
      Array.from({ length: 3 }).flatMap((_, i) => [
        { name: `Sweet Spot ${i + 1}`, durationSec: 360, pctFtp: 88, zone: 3, cadenceTarget: "88-94" },
        { name: "Recovery", durationSec: 240, pctFtp: 54, zone: 1, cadenceTarget: "82-88" },
      ]),
      [{ name: "Cooldown", durationSec: 480, pctFtp: 50, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-ss-step-60",
    name: "Sweet Spot 4x8 Progression",
    tags: ["Sweet Spot", "Base"],
    description:
      "Four 8-minute Sweet Spot intervals at 89% FTP bridging entry and mid-level aerobic capacity.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 420, pctFtp: 58, zone: 2, cadenceTarget: "86-92" }],
      Array.from({ length: 4 }).flatMap((_, i) => [
        { name: `Sweet Spot ${i + 1}`, durationSec: 480, pctFtp: 89, zone: 3, cadenceTarget: "88-95" },
        { name: "Recovery", durationSec: 180, pctFtp: 54, zone: 1, cadenceTarget: "82-88" },
      ]),
      [{ name: "Cooldown", durationSec: 540, pctFtp: 50, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-ss-75",
    name: "Sweet Spot 3x16 Sustained",
    tags: ["Sweet Spot", "Base", "Climbing"],
    description:
      "Three extended 16-minute blocks at 90% FTP building sustained climbing and TT durability.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 480, pctFtp: 58, zone: 2, cadenceTarget: "86-92" }],
      Array.from({ length: 3 }).flatMap((_, i) => [
        { name: `Sweet Spot ${i + 1}`, durationSec: 960, pctFtp: 90, zone: 3, cadenceTarget: "88-94" },
        { name: "Recovery", durationSec: 240, pctFtp: 54, zone: 1, cadenceTarget: "82-88" },
      ]),
      [{ name: "Cooldown", durationSec: 420, pctFtp: 50, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-thr-intro-45",
    name: "Threshold Starter 4x4",
    tags: ["Threshold", "Beginner", "Short"],
    description:
      "Accessible threshold introduction with four 4-minute blocks at 96% FTP and generous recovery.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 420, pctFtp: 58, zone: 2, cadenceTarget: "86-92" }],
      Array.from({ length: 4 }).flatMap((_, i) => [
        { name: `Threshold ${i + 1}`, durationSec: 240, pctFtp: 96, zone: 4, cadenceTarget: "88-95" },
        { name: "Recovery", durationSec: 210, pctFtp: 52, zone: 1, cadenceTarget: "82-88" },
      ]),
      [{ name: "Cooldown", durationSec: 480, pctFtp: 50, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-thr-mid-45",
    name: "Threshold 3x7 Steady",
    tags: ["Threshold", "Short", "Build"],
    description:
      "Three 7-minute steady threshold efforts at 98% FTP built for 45-minute weekday windows.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 360, pctFtp: 60, zone: 2, cadenceTarget: "88-94" }],
      Array.from({ length: 3 }).flatMap((_, i) => [
        { name: `Threshold ${i + 1}`, durationSec: 420, pctFtp: 98, zone: 4, cadenceTarget: "90-95" },
        { name: "Recovery", durationSec: 240, pctFtp: 52, zone: 1, cadenceTarget: "82-88" },
      ]),
      [{ name: "Cooldown", durationSec: 360, pctFtp: 50, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-thr-3x10",
    name: "Threshold 3x10 Builder",
    tags: ["Threshold", "Build", "Sustained"],
    description:
      "Three 10-minute blocks at 98% FTP expanding time-to-exhaustion cleanly toward 2x20.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 420, pctFtp: 58, zone: 2, cadenceTarget: "88-94" }],
      Array.from({ length: 3 }).flatMap((_, i) => [
        { name: `Threshold ${i + 1}`, durationSec: 600, pctFtp: 98, zone: 4, cadenceTarget: "88-95" },
        { name: "Recovery", durationSec: 300, pctFtp: 52, zone: 1, cadenceTarget: "82-88" },
      ]),
      [{ name: "Cooldown", durationSec: 480, pctFtp: 50, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-thr-75-tt",
    name: "Time Trial 3x15 Aero",
    tags: ["Threshold", "TT", "Specialty"],
    description:
      "Three sustained 15-minute race-pace threshold blocks at 99% FTP for TT and climbing peaks.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 540, pctFtp: 60, zone: 2, cadenceTarget: "88-94" }],
      Array.from({ length: 3 }).flatMap((_, i) => [
        { name: `Aero TT ${i + 1}`, durationSec: 900, pctFtp: 99, zone: 4, cadenceTarget: "88-95" },
        { name: "Recovery", durationSec: 300, pctFtp: 52, zone: 1, cadenceTarget: "82-88" },
      ]),
      [{ name: "Cooldown", durationSec: 360, pctFtp: 50, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-vo2-intro-45",
    name: "VO2 Intro 5x2",
    tags: ["VO2max", "Beginner", "Short"],
    description:
      "Introductory VO2 max stimulus: five crisp 2-minute intervals at 112% FTP with 3-minute rests.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 480, pctFtp: 58, zone: 2, cadenceTarget: "88-94" }],
      Array.from({ length: 5 }).flatMap((_, i) => [
        { name: `VO2 ${i + 1}`, durationSec: 120, pctFtp: 112, zone: 5, cadenceTarget: "95-102" },
        { name: "Recovery", durationSec: 180, pctFtp: 50, zone: 1, cadenceTarget: "80-88" },
      ]),
      [{ name: "Cooldown", durationSec: 720, pctFtp: 50, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-vo2-step-45",
    name: "VO2 Ladder 4x3",
    tags: ["VO2max", "Short", "Build"],
    description:
      "Four 3-minute aerobic ceiling efforts at 114% FTP designed for 45-minute build sessions.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 420, pctFtp: 58, zone: 2, cadenceTarget: "88-94" }],
      Array.from({ length: 4 }).flatMap((_, i) => [
        { name: `VO2 ${i + 1}`, durationSec: 180, pctFtp: 114, zone: 5, cadenceTarget: "95-105" },
        { name: "Recovery", durationSec: 180, pctFtp: 50, zone: 1, cadenceTarget: "80-88" },
      ]),
      [{ name: "Cooldown", durationSec: 840, pctFtp: 50, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-vo2-4x4",
    name: "Classic VO2 4x4",
    tags: ["VO2max", "Build", "Polarized"],
    description:
      "Norwegian-style 4x4 minute VO2 max intervals at 113% FTP with 3-minute easy recoveries.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 600, pctFtp: 58, zone: 2, cadenceTarget: "88-94" }],
      Array.from({ length: 4 }).flatMap((_, i) => [
        { name: `VO2 ${i + 1}`, durationSec: 240, pctFtp: 113, zone: 5, cadenceTarget: "95-104" },
        { name: "Recovery", durationSec: 180, pctFtp: 50, zone: 1, cadenceTarget: "80-88" },
      ]),
      [{ name: "Cooldown", durationSec: 1320, pctFtp: 55, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-ana-intro-45",
    name: "Anaerobic Intro 6x45s",
    tags: ["Anaerobic", "Short", "CX"],
    description:
      "Six sharp 45-second attacks at 128% FTP with full recovery to build repeatable surge capacity.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 480, pctFtp: 58, zone: 2, cadenceTarget: "88-94" }],
      Array.from({ length: 6 }).flatMap((_, i) => [
        { name: `Surge ${i + 1}`, durationSec: 45, pctFtp: 128, zone: 6, cadenceTarget: "98-108" },
        { name: "Recovery", durationSec: 195, pctFtp: 50, zone: 1, cadenceTarget: "80-88" },
      ]),
      [{ name: "Cooldown", durationSec: 780, pctFtp: 50, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
  {
    id: "w-sprint-short-30",
    name: "Express Sprint Openers",
    tags: ["Sprint", "Short", "Taper"],
    description:
      "Four crisp 12-second neuromuscular sprints at 165% FTP keeping legs snappy during taper weeks.",
    intervals: mkIntervals(
      [{ name: "Warmup", durationSec: 480, pctFtp: 58, zone: 2, cadenceTarget: "88-94" }],
      Array.from({ length: 4 }).flatMap((_, i) => [
        { name: `Sprint ${i + 1}`, durationSec: 12, pctFtp: 165, zone: 7, cadenceTarget: "108-120" },
        { name: "Recovery", durationSec: 228, pctFtp: 52, zone: 1, cadenceTarget: "82-88" },
      ]),
      [{ name: "Cooldown", durationSec: 360, pctFtp: 50, zone: 1, cadenceTarget: "84-90" }],
    ),
  },
];
