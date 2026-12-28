import {preference,styleOf,fitEvidence} from "./variety.mjs";
import { suitsRider } from "./dose.mjs";
import { healthOf } from "./health.mjs";
import { kindOf } from "./levels.mjs";
import { fitWorkout } from "./training.mjs";

// An offline query is a union of alternatives. All the constraints inside an
// alternative apply together. Numeric comparisons use the actual work blocks.
const names = [
  "",
  "Recovery",
  "Endurance",
  "Tempo",
  "Threshold",
  "VO₂ max",
  "Anaerobic",
  "Sprint",
];
const labels = {
  sweet: "Sweet Spot",
  hard: "Hard efforts",
  easy: "Easy spin",
  over: "Over-unders",
  ...Object.fromEntries(names.map((s, i) => [i, s])),
};
const focusIds = {
  recovery: 1,
  endurance: 2,
  tempo: 3,
  threshold: 4,
  vo2: 5,
  anaerobic: 6,
  sprint: 7,
  sweet: "sweet",
  hard: "hard",
  over: "over",
  any: 0,
};
const words = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};
const fold = (s) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replaceAll("ø", "o")
    .replace(/[’']/g, "")
    .replace(/×/g, "x")
    .replace(/[–—]/g, "-")
    .replaceAll("≤", "<=")
    .replaceAll("≥", ">=");
function normalize(text) {
  return fold(text.slice(0, 800))
    .replace(
      /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -]five\b/g,
      (_, n) => String(words[n] + 5),
    )
    .replace(/\b[a-z]+\b/g, (w) =>
      Object.hasOwn(words, w) ? String(words[w]) : w,
    )
    .replace(/\b(?:an?|1)\s+(?:hour|hr)\s+(?:and\s+)?a\s+half\b/g, "90min")
    .replace(
      /\b(\d+)\s+and a half\s+(?:hours?|hrs?)\b/g,
      (_, n) => Number(n) * 60 + 30 + "min",
    )
    .replace(/\bhalf (?:an? )?(hour|hr)\b/g, "30min")
    .replace(/\ban? (?:hour|hr)\b/g, "1 hour")
    .replace(
      /\b(\d+)\s*(?:hours?|hrs?|h)\s*(?:and )?(\d{1,2})(?:\s*(?:minutes?|mins?|m))?\b/g,
      (_, h, m) => String(Number(h) * 60 + Number(m)) + "min",
    )
    .replace(
      /\b(\d{1,2}):(\d{2})\b/g,
      (_, h, m) => String(Number(h) * 60 + Number(m)) + "min",
    )
    .replace(/(\d)-(minute|hour|second)/g, "$1 $2")
    .replace(/\bvo\s*2\s*(?:max)?/g, "vo2 ")
    .replace(/\bsweet[ -]?spot\b/g, "sweetspot")
    .replace(/\bover[- /]?unders?\b/g, "overunder")
    .replace(/\bzone\s*([1-7])\b/g, "z$1")
    .replace(/\b(?:less than or equal to|no longer than)\b/g, "<=")
    .replace(/\b(?:greater than or equal to|no shorter than)\b/g, ">=")
    .replace(/\b(?:greater than)\b/g, ">")
    .replace(
      /\b(any|no) (?:intensity|stress|tss|if) (?:limits?|cap|restriction)\b|\bany (?:intensity|stress|tss|if)\b/g,
      " ",
    )
    .replace(/\b(no more than|at most|up to|maximum(?: of)?|not over)\b/g, "<=")
    .replace(/\b(no less than|at least|minimum(?: of)?|not under)\b/g, ">=")
    .replace(/\b(under|below|less than|shorter than)\b/g, "<")
    .replace(/\b(over|above|more than|longer than)\b/g, ">")
    .replace(/\b(or less|or shorter|max(?:imum)?)\b/g, " upperbound ")
    .replace(
      /\b(or more|or longer(?!\s+(?:sweetspot|z[1-7]|endurance|threshold|tempo|recovery|vo2))|minimum|and up|plus)\b/g,
      " lowerbound ",
    )
    .replace(
      /\bbetween\s+([\d.]+(?:\s*(?:min(?:ute)?s?|hours?|hrs?|h|m)\b)?)\s+and\s+([\d.]+)/g,
      "$1-$2",
    )
    .replace(/\s+/g, " ")
    .trim();
}

function readiness(text) {
  let tired = false;
  let s = text
    .replace(
      /\b(?:not|never) (?:too |very )?(?:tired|fatigued|sore|exhausted|worn out|sleepy)\b|\bno fatigue\b/g,
      " ",
    )
    .replace(
      /\b(?:slept|sleep(?: of)?|got)\s*(?:only |just |about |for )?(\d+(?:\.\d+)?)\s*(h(?:ours?|rs?)?|min(?:ute)?s?)\b(?: (?:of )?sleep)?|\b(\d+(?:\.\d+)?)\s*(h(?:ours?|rs?)?|min(?:ute)?s?)\s+(?:of )?sleep\b/g,
      (match, n, u, x, v) => {
        if (match.startsWith("got") && !match.includes("sleep")) return match;
        if (Number(n || x) / ((u || v).startsWith("m") ? 60 : 1) < 6)
          tired = true;
        return " ";
      },
    );
  s = s.replace(
    /\b(?:tired|heavy legs?|legs (?:feel )?heavy|poor (?:sleep|recovery)|bad sleep|rough (?:night|sleep)|sore|exhausted|fatigued?|drained|worn out|cooked|wrecked|low energy|sleep deprived|slept (?:badly|poorly)|didnt sleep(?: well)?|no sleep|under.?recovered|not recovered|low recovery|legs are toast|feel(?:ing)? like (?:trash|garbage)|felt like (?:trash|garbage)|trashed|shattered|wiped(?: out)?|run down|running on fumes|didnt get much sleep|sleep was (?:poor|bad|awful)|low hrv|not feeling (?:great|good|fresh))\b/g,
    () => {
      tired = true;
      return " ";
    },
  );
  return { text: s, tired };
}

const focusMap = [
  ["sweet", /\b(?:sweetspot|sst)\b/g],
  ["over", /\boverunder\b/g],
  [
    1,
    /\b(?:recovery|recover|restorative|very easy|gentle|leg flush|no intensity|not hard)\b/g,
  ],
  [2, /\b(?:endurance|base|aerobic)\b/g],
  [3, /\btempo\b/g],
  [4, /\b(?:threshold|ftp(?! test))\b/g],
  [5, /\b(?:vo2|attack)\b/g],
  [6, /\banaerobic\b/g],
  [7, /\b(?:sprints?|sprinting|neuromuscular)\b/g],
  ["easy", /\b(?:easy|easier|light|chill|relaxed)\b/g],
  ["hard", /\b(?:hard(?:er)?|tough|intense|high intensity|hiit)\b/g],
];

// Read "no sprints, VO2 or threshold" as one exclusion list before splitting
// positive alternatives. Otherwise "or" can turn an excluded effort into a match.
const focusWord =
  "(?:z[1-7]|" + focusMap.map(([, re]) => re.source).join("|") + ")";
const negative = new RegExp(
  "\\b(?:dont want(?: to do)?|nothing(?: too)?|leave out|anything but|without|except|excluding|exclude|skip|avoid|no|not)\\s+(?:(?:any|the|a|an|more|very)\\s+)*(" +
    focusWord +
    ")\\b",
  "g",
);
const continuation = new RegExp(
  "^\\s*(?:,\\s*(?:(?:or|and)\\s+)?|(?:or|and)\\s+)(" + focusWord + ")\\b",
);
function exclusions(text) {
  const avoid = new Set();
  const collect = (word) => {
    const id = /^z[1-7]$/.test(word)
      ? +word[1]
      : focusMap.find(([, re]) => word.match(re))?.[0];
    if (id) avoid.add(id);
  };
  let from = 0,
    rest = "",
    match;
  negative.lastIndex = 0;
  while ((match = negative.exec(text))) {
    rest += text.slice(from, match.index) + " ";
    collect(match[1]);
    from = negative.lastIndex;
    for (let item; (item = continuation.exec(text.slice(from)));) {
      collect(item[1]);
      from += item[0].length;
    }
    negative.lastIndex = from;
  }
  return { positive: rest + text.slice(from), avoid: [...avoid] };
}
const fillers = new Set(
  `i ive im id me my want looking find like give us show need something do doing lets
for and or to up on of the a an any can could would should with without please in
about have got get only just around by within before after work today this tonight
morning evening afternoon ride rides riding spin cycling bike session sessions
trainer training workouts workout intervals interval available time minutes minute
mins long short shorter longer willing open duration if than swap instead feel
feeling legs from yesterday last night sleep slept fresh ready well rested good great
strong energy motivated recovered fully very pretty bit really right now more less no
not nothing too as at but you recommend recommended what how fit make enough room
spare is it theres some so exactly easyday quick avoid skip except exclude upperbound
lowerbound am going dont anything go done mind happy still fairly havent had per left
until free window little limit given thats maybe suggest suggestions suggestion
okay ok effort efforts yesterdays dinner breakfast lunch meeting actually think try
somewhere hoping preferably keep taking day days week weekend`.split(/\s+/),
);
function addLimit(out, key, n, op, after = "") {
  const bound = (out.limits[key] ??= {});
  op = op || (after === "+" || after === "lowerbound" ? ">=" : "<=");
  if (op === "=") {
    bound.min = bound.max = n;
    return;
  }
  if (op.startsWith(">")) {
    bound.min = n;
    bound.openMin = op === ">";
  } else {
    bound.max = n;
    bound.openMax = op === "<";
  }
}
const asMinutes = (n, u) => +n * (u?.startsWith("h") ? 60 : 1);
const capacity =
  /\b(?:only|just|have|got|spare|within|can ride|time limit|window|upperbound)\s*$/;

function parseClause(input) {
  const out = {
    limits: {},
    focus: [],
    avoid: [],
    terms: [],
    intervals: [],
    anyTime: false,
    order: "",
  };
  let text = input.replace(
    /\b(?:any (?:duration|time|length)|no time (?:limit|cap)|time (?:doesnt matter|is open)|open (?:to )?(?:duration|time)|as long as|unlimited time|duration (?:doesnt matter|is open))\b/g,
    () => {
      out.anyTime = true;
      return " ";
    },
  );
  if (/\b(?:longer|longest|long)\b/.test(text)) out.order = "long";
  else if (/\b(?:shorter|shortest|short|quick)\b/.test(text))
    out.order = "short";
  text = text.replace(
    /\b(\d{1,2})\s*(?:x|by|sets? of)\s*(\d{1,3})\s*(s(?:ec(?:ond)?s?)?|min(?:ute)?s?|m)?\b/g,
    (_, count, n, units) => {
      out.intervals.push({
        count: +count,
        seconds: +n * (units?.startsWith("s") ? 1 : 60),
      });
      return " ";
    },
  );
  // Range expressions are parsed before upper bounds so a minimum is never
  // mistaken for the entire time available.
  text = text.replace(
    /\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)?\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/g,
    (_, lo, u, hi, v) => {
      addLimit(out, "minutes", asMinutes(lo, u || v), ">=");
      addLimit(out, "minutes", asMinutes(hi, v), "<=");
      return " ";
    },
  );
  // A block of work inside the ride has its own target, independent of
  // wall-clock time. Count the actual blocks even in mixed-zone sessions.
  text = text.replace(
    /\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\s+(?:at|in)\s+(z[1-7]|threshold|ftp|endurance|recovery|tempo|vo2|sweetspot|anaerobic|sprint)\b/g,
    (match, n, unit, word, pos, source) => {
      const before = source.slice(0, pos);
      if (capacity.test(before) || /(?:[<>=]|exactly)\s*$/.test(before))
        return match;
      const id = word.startsWith("z")
        ? +word[1]
        : focusMap.find(([, re]) => word.match(re))[0];
      (out.zoneTimes ??= []).push({
        id,
        minutes: asMinutes(n, unit),
        literal: word.startsWith("z"),
      });
      return " ";
    },
  );
  const metric = (k) =>
    k === "level" ? k : k === "if" || k.startsWith("intensity") ? "ifVal" : "tss";
  text = text.replace(
    /\b(tss|training stress|level|if|intensity factor)\b\s*(?:of |is )?(<=|>=|<|>|=)?\s*(\d*\.?\d+)(?:\s*(?:-|to)\s*(\d*\.?\d+))?\s*(\+|lowerbound|upperbound)?/g,
    (_, k, op, n, hi, after) => {
      // No ride has exactly this level, and nobody means everything below it.
      if (k === "level" && !op && !hi && !after) [op, n, hi] = ["", n - 0.5, +n + 0.5];
      addLimit(out, metric(k), +n, hi ? ">=" : op, after);
      if (hi) addLimit(out, metric(k), +hi, "<=");
      return " ";
    },
  );
  text = text.replace(
    /(<=|>=|<|>|=)?\s*(\d*\.?\d+)\s*(tss|if)\b\s*(\+|lowerbound|upperbound)?/g,
    (_, op, n, k, after) => {
      addLimit(out, metric(k), +n, op, after);
      return " ";
    },
  );
  text = text.replace(
    /(<=|>=|<|>|=|exactly\s+)?\s*(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b\s*(\+|lowerbound|upperbound)?/g,
    (match, op, n, u, after, pos, source) => {
      const available =
        capacity.test(source.slice(0, pos)) ||
        /^\s*(?:available|left|before|to ride|window|only)\b/.test(
          source.slice(pos + match.length),
        );
      if (!op && !after && !available) {
        (out.limits.minutes ??= {}).target = asMinutes(n, u);
        return " ";
      }
      addLimit(
        out,
        "minutes",
        asMinutes(n, u),
        op?.startsWith("exactly") ? "=" : op,
        after,
      );
      return " ";
    },
  );
  text = text.replace(
    /\b(?:i have|ive got|only have|got|spare|for)\s*(?:only |just )?(\d{2,3})\b/g,
    (_, n) => {
      addLimit(out, "minutes", +n, "<=");
      return " ";
    },
  );
  const focus = (id, offset, s) => {
    const exclude =
      /(?:\bno|\bnot|\bexcept|\bskip|\bavoid|\bwithout|\bdont want|\bexclude|\banything but|\bno more|-)\s*$/.test(
        s.slice(0, offset),
      );
    const arr = exclude ? out.avoid : out.focus;
    if (!arr.includes(id)) arr.push(id);
    return " ";
  };
  text = text.replace(/\bz(?:one)?\s*([1-7])\b/g, (_, z, pos, s) =>
    focus(+z, pos, s),
  );
  for (const [id, pattern] of focusMap)
    text = text.replace(pattern, (_, pos, s) => focus(id, pos, s));
  if (
    out.focus.some(
      (z) => typeof z === "number" || z === "sweet" || z === "over",
    )
  )
    out.focus = out.focus.filter((z) => z !== "hard" && z !== "easy");
  out.terms = [
    ...new Set(text.match(/[a-z0-9]+/g)?.filter((t) => !fillers.has(t))),
  ];
  return out;
}

export function parseQuery(raw = "") {
  const literal = raw.trim().match(/^["“]([^"”]{1,160})["”]$/);
  if (literal) {
    const branch = parseClause("");
    branch.title = fold(literal[1].trim());
    return { branches: [branch], tired: false };
  }
  const { text, tired } = readiness(normalize(raw));
  const { positive, avoid } = exclusions(text);
  const clauses = positive.split(/\s+(?:or|alternatively)\s+/);
  const branches = clauses
    .map(parseClause)
    .filter(
      (b) =>
        clauses.length === 1 ||
        b.focus.length ||
        b.terms.length ||
        b.avoid.length ||
        b.intervals.length ||
        b.zoneTimes ||
        b.anyTime ||
        Object.keys(b.limits).length,
    );
  if (!branches.length) branches.push(parseClause(""));
  const withTime = branches.filter((b) => b.limits.minutes);
  // “45 minutes threshold or longer sweet spot” splits at 45 minutes.
  if (
    withTime.length === 1 &&
    branches.some((b) => !b.limits.minutes && b.order === "long")
  ) {
    const time = withTime[0].limits.minutes;
    if (time.target != null) withTime[0].limits.minutes = { max: time.target };
  }
  const byMetric = Object.fromEntries(
    ["ifVal", "tss", "level"].map((k) => [k, branches.filter((b) => b.limits[k])]),
  );

  for (const b of branches) {
    b.avoid = [...new Set([...avoid, ...b.avoid])];
    if (withTime.length === 1 && !b.limits.minutes && !b.anyTime) {
      const time = withTime[0].limits.minutes;
      b.limits.minutes =
        b.order === "long" && time.max
          ? { min: time.max, openMin: true }
          : { ...time };
    }
    for (const key of ["ifVal", "tss", "level"]) {
      const values = byMetric[key];
      if (values.length === 1 && !b.limits[key])
        b.limits[key] = { ...values[0].limits[key] };
    }
    if (b.avoid.includes("hard") && b.focus[0] === "easy") b.focus = [1];
  }
  const query = { branches, tired };
  if (
    !tired &&
    branches.length === 1 &&
    !branches[0].avoid.length &&
    !branches[0].zoneTimes &&
    !Object.keys(branches[0].limits).length &&
    raw.trim()
  )
    query.lookup = fold(raw.trim());
  return query;
}

const fmt = (n) => +n.toFixed(2);
export function describeQuery(q) {
  const titles = q.branches.map((b) => {
    const tags = [];
    if (b.title) tags.push("“" + b.title + "”");
    for (const [k, v] of Object.entries(b.limits)) {
      const name = { minutes: "min", tss: "TSS", level: "Level" }[k] ?? "IF";
      if (v.target != null) tags.push("Target " + fmt(v.target) + " min");
      if (v.min == null && v.max == null) continue;
      const value =
        v.min != null && v.max != null
          ? v.min === v.max
            ? "= " + fmt(v.min)
            : fmt(v.min) + "–" + fmt(v.max)
          : v.min != null
            ? (v.openMin ? "> " : "≥ ") + fmt(v.min)
            : (v.openMax ? "< " : "≤ ") + fmt(v.max);
      tags.push(k === "level" ? name + " " + value : value + " " + name);
    }
    if (b.anyTime && !b.limits.minutes) tags.push("Any duration");
    if (b.focus.length) tags.push(b.focus.map((id) => labels[id]).join(" / "));
    for (const z of b.zoneTimes || [])
      tags.push(
        fmt(z.minutes) + " min in " + (z.literal ? "Z" + z.id : labels[z.id]),
      );
    for (const id of b.avoid) tags.push("No " + labels[id]);
    for (const { count, seconds } of b.intervals)
      tags.push(
        count + " × " + (seconds % 60 ? seconds + " s" : seconds / 60 + " min"),
      );
    if (b.order)
      tags.push(b.order === "long" ? "Longer first" : "Shorter first");
    if (b.terms.length) tags.push("“" + b.terms.join(" ") + "”");
    return tags.join(" · ");
  });
  return [...new Set(titles.filter(Boolean))].join("  or  ");
}

const index = new WeakMap();
function details(w) {
  let entry = index.get(w);
  if (!entry) {
    const title = fold(w.name || "");
    const text = [
      title,
      fold((w.tags || []).join(" ")),
      fold(w.technicalName || ""),
      fold(w.source || ""),
      fold(w.description || ""),
    ].join(" ");
    let sweet = 0,
      threshold = 0;
    for (const b of w.intervals) {
      if (b.pctFtp >= 88 && b.pctFtp < 95) sweet += b.durationSec;
      if (b.pctFtp >= 95 && b.pctFtp <= 105) threshold += b.durationSec;
    }
    entry = {
      title,
      text,
      sweet,
      threshold,
      words: title.match(/[a-z0-9]+/g) || [],
    };
    index.set(w, entry);
  }
  return entry;
}

// A single insertion, deletion, substitution or transposition helps with
// names such as Rønnestad, while numbers and short terms always stay exact.
function near(s, t) {
  if (s.length < 5 || Math.abs(t.length - s.length) > 1) return false;
  if (s.length > t.length) return near(t, s);
  let i = 0;
  while (i < s.length && s[i] === t[i]) i++;
  return s.length < t.length
    ? s.slice(i) === t.slice(i + 1)
    : s.slice(i + 1) === t.slice(i + 1) ||
        (s[i] === t[i + 1] &&
          s[i + 1] === t[i] &&
          s.slice(i + 2) === t.slice(i + 2));
}
function hasFocus(w, id) {
  const dur = w.durationSec ?? w.durationMin * 60;
  if (id === "sweet")
    return details(w).sweet >= Math.min(480, dur * 0.2) && w.peak <= 105;
  if (id === "over") return /over[\s/-]?under/i.test(w.least ? w.brief : details(w).text);
  if (id === "easy") return w.zone <= 2 && w.peak <= 75 && w.ifVal <= 0.68;
  if (id === "hard") return w.zone >= 4 || w.ifVal >= 0.86;
  if (id === 4 && details(w).threshold < Math.min(240, dur * 0.14))
    return false;
  return w.zone === id && w.peak <= [0, 54, 75, 87, 105, 120, 150, 300][id];
}
function excludes(w, id) {
  if (id === "hard") return w.zone >= 4 || w.peak > 94;
  if (typeof id === "number" && id >= 4) return w.zones[id] > 0;
  return hasFocus(w, id);
}
function fits(n, r) {
  return !(
    (r.min != null && (r.openMin ? n <= r.min : n < r.min)) ||
    (r.max != null && (r.openMax ? n >= r.max : n > r.max))
  );
}
function workSeconds(w, id, literal = false) {
  if (id === "sweet") return details(w).sweet;
  if (id === 4 && !literal) return details(w).threshold;
  return w.zones[id];
}

function category(w) {
  return w.isSweetSpot && details(w).sweet > details(w).threshold
    ? "sweet"
    : [
        "",
        "recovery",
        "endurance",
        "tempo",
        "threshold",
        "vo2",
        "anaerobic",
        "sprint",
      ][w.zone];
}

function evaluate(w, b, levels) {
  // As on the card, which rounds up.
  const minutes = w.durationMin ?? Math.ceil(w.durationSec / 60);
  for (const key in b.limits)
    if (!fits(key === "minutes" ? minutes : w[key], b.limits[key])) return;
  if (b.avoid.some((id) => excludes(w, id))) return;
  if (b.title && !details(w).title.includes(b.title)) return;
  const id = b.focus.find((id) => hasFocus(w, id));
  if (b.focus.length && !id) return;
  let score = 0;
  for (const z of b.zoneTimes || []) {
    const actual = workSeconds(w, z.id, z.literal) / 60;
    if (!actual) return;
    score -= Math.abs(actual - z.minutes) * 0.08;
  }
  for (const target of b.intervals) {
    let count = 0;
    for (const block of w.intervals) {
      if (
        block.durationSec === target.seconds &&
        block.pctFtp >= Math.min(80, w.peak * 0.9)
      )
        count++;
    }
    if (count !== target.count) return;
  }
  for (const term of b.terms) {
    const { title, text, words } = details(w);
    if (title.includes(term)) score += 8;
    else if (text.includes(term)) score += 3;
    else if (words.some((t) => near(term, t))) score += 1;
    else return;
  }
  // Reward sustained work in the focus zone. A little extra work can
  // outweigh a few minutes of duration error, never a wildly different ride.
  if (id === "sweet" || typeof id === "number") {
    const fraction = workSeconds(w, id) / (60 * minutes);
    const typical =
      id === "sweet" ? 0.55 : [1, 1, 0.85, 0.6, 0.55, 0.3, 0.16, 0.04][id];
    score += Math.min(1, fraction / typical) + fraction * 0.1;
  } else if (id === "hard") score += Math.min(1.15, w.ifVal);

  const level = levels?.[kindOf(w)];
  if (level != null) score -= Math.min(0.45, Math.abs(level - w.level) * 0.08);
  const target = b.limits.minutes?.target;
  if (target != null) score -= Math.abs(minutes - target) * 0.045;
  return score;
}

/** The id in the library of a workout that `fitWorkout` in training.mjs made longer. */
export const libraryId = (id) => String(id).replace(/(?:~[bf]1)?@\d+$/, "");
const copies = new WeakMap();
/** Different native recipes can converge at a given length. List the same
 * prescription once per goal, while keeping title lookup and saved IDs separate.
 * Imported files retain their source and title as part of their identity. */
export function copyOf(w) {
  if (!copies.has(w))
    copies.set(w, [w.least ? kindOf(w) : w.name, w.source, ...w.intervals.map((b) => `${b.durationSec}@${b.pctFtp}/${b.cadenceTarget ?? ""}`)].join("|"));
  return copies.get(w);
}

/** A workout of Aero's own catalog at the wanted length, if its hard part fits in there.
 * "Up to an hour" is an hour. */
function sized(w, { target, min, max, openMin, openMax } = {}) {
  if (!w.least || (target == null && min == null && max == null)) return w;
  const low = Math.max(w.least, 15 * Math.ceil(((min ?? 0) + (openMin ? 1 : 0)) / 15));
  const high = Math.min(w.longest, 15 * Math.floor(((max ?? w.longest) - (openMax ? 1 : 0)) / 15));
  const minutes = target == null ? (max == null ? low : high) : Math.round(target / 15) * 15;
  if (minutes < low || minutes > high) return null;
  const candidate = fitWorkout(w, minutes);
  return candidate.durationMin === minutes ? candidate : null;
}

export const isTest = (w) => w.isTrainerTest || w.isRampTest || (!w.least && /\b(?:ftp|ramp) test\b/i.test(w.name));

export function alternativesFor(library, anchor, kind = "Similar") {
  if (anchor.isTrainerTest && kind === "Different style") return [];
  if (anchor.isTrainerTest) {
    return library
      .filter((w) => w.family === anchor.family && w.id !== anchor.id)
      .filter(
        (w) =>
          kind === "Similar" ||
          (kind === "Shorter"
            ? w.durationSec < anchor.durationSec
            : kind === "Longer"
              ? w.durationSec > anchor.durationSec
              : kind === "Easier"
                ? w.level < anchor.level
                : w.level > anchor.level),
      );
  }
  const focus = category(anchor);
  const fraction = (w) =>
    workSeconds(w, focus === "sweet" ? "sweet" : anchor.zone) / w.durationSec;
  const rows = [];
  const own = libraryId(anchor.id);
  const seen = new Set([copyOf(anchor)]);
  const quarters = anchor.durationMin / 15;
  const target =
    kind === "Shorter" ? Math.floor(quarters * 0.75) * 15 : kind === "Longer" ? Math.ceil(quarters * 1.25) * 15 : anchor.durationMin;
  for (const one of library) {
    const w = sized(one, { target });
    if (!w || one.id === own || category(w) !== focus || isTest(w) || seen.has(copyOf(w))) continue;
    seen.add(copyOf(w));
    if (kind === "Different style" &&
        (w.durationSec !== anchor.durationSec || styleOf(w) === styleOf(anchor) || Math.abs(w.level - anchor.level) > 1))
      continue;
    const seconds = w.durationSec - anchor.durationSec;
    const level = w.level - anchor.level;
    if (
      (kind === "Shorter" && seconds >= 0) ||
      (kind === "Longer" && seconds <= 0) ||
      (kind === "Easier" && level >= 0) ||
      (kind === "Harder" && level <= 0)
    )
      continue;
    const cost =
      Math.abs(seconds) / 600 +
      Math.abs(level) +
      2 * Math.abs(fraction(w) - fraction(anchor));
    rows.push({ w, cost });
  }
  return rows.sort((a, b) => a.cost - b.cost).map(({ w }) => w);
}

/** Up to two rides that train the same as `planned`, are as long and about as hard. */
export function alternatesFor(library, planned) {
  if (isTest(planned) || planned.isRampTest) return [];
  return alternativesFor(library, planned)
    .filter((w) => Math.abs(w.durationMin - planned.durationMin) <= 5 && Math.abs(w.level - planned.level) <= 1)
    .slice(0, 2);
}

const MOODS = [
  ["Endurance", ["endurance"]],
  ["Steady", ["tempo", "sweet"]],
  ["Punchy", ["vo2", "anaerobic"]],
];
/** For a day without a plan: an endurance, a steady and a punchy ride of `minutes` near the
 * rider's levels. They change from day to day. `first` is the ride that Today suggests. */
export function trainNow(library, { levels, rider, minutes = 60, day, first }) {
  const turn = Math.round(Date.parse(day + "T12:00:00Z") / 86400e3);
  const mine = first && kindOf(first);
  return MOODS.flatMap(([mood, kinds]) => {
    if (kinds.includes(mine) && suitsRider(first, rider, levels)) return [[mood, first]];
    const kind = kinds[turn % kinds.length];
    const rows = [];
    for (const one of library) {
      if (kindOf(one) !== kind || isTest(one)) continue;
      const w = sized(one, { target: minutes });
      if (!w || kindOf(w) !== kind || w.ifVal > 1.05 || !suitsRider(w, rider, levels)) continue;
      rows.push([Math.abs(w.durationMin - minutes) / 10 + Math.abs(w.level - (levels[kind] ?? w.level)), w]);
    }
    rows.sort(([a], [b]) => a - b);
    const near = rows.filter(([cost]) => cost <= rows[0][0] + 1).slice(0, 5);
    return near.length ? [[mood, near[Math.floor(turn / kinds.length) % near.length][1]]] : [];
  });
}

/** `levels` are the rider's own, and `level` is the one that they filter by. */
export function searchLibrary(library, q, { duration, zones, levels, level, rider } = {}) {
  // Score each alternative on its own scale and interleave by rank. Otherwise
  // a request preferring longer sessions can bury every short alternative.
  const groups = q.branches.map((branch) => {
    const b = { ...branch, limits: { ...branch.limits } };
    // Enforce both sets of bounds. The slider's target orders the remaining
    // results even when the typed request adds a time limit: rides of exactly
    // that length, as the cards show it, then the best of the others.
    if (duration?.target != null)
      b.limits.minutes = { ...b.limits.minutes, target: duration.target };
    else if (duration && !b.limits.minutes) b.limits.minutes = duration;
    if (zones?.length && !b.focus.length) b.focus = zones;
    const rows = [];
    for (const one of library) {
      const w = sized(one, b.limits.minutes);
      if (!w) continue;
      // The library also serves as a title lookup. A workout's proper name
      // can contain zone or time words that don't describe its actual blocks.
      if (zones?.length && !zones.includes(w.zone)) continue;
      if (
        duration &&
        duration !== b.limits.minutes &&
        !fits(w.durationMin ?? Math.ceil(w.durationSec / 60), duration)
      )
        continue;
      if (q.lookup && details(w).title === q.lookup) {
        rows.push({ w, score: Infinity });
        continue;
      }
      const score = evaluate(w, b, levels);
      if (score != null) rows.push({ w, score: score - (suitsRider(w, rider, levels) ? 0 : 1.5) });
    }
    const time = b.limits.minutes;
    const order =
      b.order || (time?.max != null && time.target == null ? "long" : "");
    rows.sort((a, b) => {
      // A workout found by its title has an infinite score and stays first.
      if (Number.isFinite(a.score) && Number.isFinite(b.score)) {
        const longer = a.w.durationSec - b.w.durationSec;
        if (order && longer) return order === "long" ? -longer : longer;
        const exact = ({ w }) => w.durationMin === duration?.target;
        if (exact(a) !== exact(b)) return exact(a) ? -1 : 1;
        const near = ({ w }) => Math.abs(w.level - level) <= 0.5;
        if (level != null && near(a) !== near(b)) return near(a) ? -1 : 1;
      }
      return b.score - a.score;
    });
    return rows;
  });
  if (groups.length === 1) return groups[0].map((x) => x.w);
  const unique = new Set();
  const length = Math.max(...groups.map((g) => g.length));
  for (let i = 0; i < length; i++)
    for (const g of groups) if (i < g.length) unique.add(g[i].w);
  return Array.from(unique);
}

export function coachQuery(raw, ai = {}) {
  const q = parseQuery(raw);
  delete q.lookup;
  const suggested = focusIds[ai.focus] ?? ai.zone;
  const empty = raw.trim() === "";
  for (const b of q.branches) {
    if (b.title) continue;
    // Explicit limits, exclusions and alternatives win over model guesses.
    if (!b.limits.minutes && !b.anyTime && !b.order) {
      if (ai.anyTime === true) b.anyTime = true;
      else if (
        Number.isInteger(ai.minutes) &&
        ai.minutes > 0 &&
        ai.minutes <= 720
      )
        b.limits.minutes = { max: ai.minutes };
      else if (empty) b.limits.minutes = { max: 60 };
    }
    if (!b.focus.length && !b.zoneTimes) {
      if (suggested && labels[suggested] && !b.avoid.includes(suggested))
        b.focus = [suggested];
      else if (
        !b.terms.length &&
        !b.avoid.length &&
        !b.intervals.length &&
        !b.limits.ifVal &&
        !b.limits.tss
      )
        b.focus = [2];
    }
    if (ai.maxTss && !b.limits.tss) b.limits.tss = { max: ai.maxTss };
    if (ai.maxIf && !b.limits.ifVal) b.limits.ifVal = { max: ai.maxIf };
    // A provider can translate an unfamiliar description into structured
    // preferences. Its interpretation is previewed separately by the UI.
    if (
      suggested &&
      !b.intervals.length &&
      !b.avoid.length &&
      !b.terms.some((t) => /^\d/.test(t))
    )
      b.terms = [];
  }
  q.tired ||= ai.tired === true;
  // An AI can add a health warning, but it can't take back one that the note has.
  const health = healthOf(raw) || ai.health;
  if (health) q.health = health;
  return q;
}
export function overrideQuery(source, which, value) {
  const q = structuredClone(source);
  delete q.lookup;
  for (const b of q.branches) {
    if (which === "time") {
      b.order = "";
      b.anyTime = value === "Any";
      if (b.anyTime) delete b.limits.minutes;
      else b.limits.minutes = { max: parseInt(value) };
    } else {
      const id = focusIds[value];
      delete b.zoneTimes;
      b.focus = id ? [id] : [];
      b.avoid = [];
    }
  }
  return q;
}
export function selectedChips(q) {
  const first = q.branches[0];
  const minutes = first.limits.minutes;
  const uniform = q.branches.every(
    (b) => JSON.stringify(b.limits.minutes) === JSON.stringify(minutes),
  );
  const focus =
    q.branches.length === 1 && first.focus.length <= 1
      ? (first.focus[0] ?? 0)
      : null;
  return {
    time:
      !uniform || minutes?.min != null || minutes?.openMax
        ? ""
        : minutes?.target != null || minutes?.max != null
          ? (minutes.target ?? minutes.max) + "m"
          : "Any",
    focus: Object.keys(focusIds).find((k) => focusIds[k] === focus) ?? "",
  };
}

// Small compatibility interface for a future mobile client with one time and zone.
export function preferences(note, time, focus, ai = {}) {
  const q = parseQuery(note),
    b = q.branches[0],
    id = b.focus[0] || focusIds[ai.focus] || ai.zone || focusIds[focus];
  return {
    minutes:
      b.limits.minutes?.target ??
      b.limits.minutes?.max ??
      (Number.isInteger(ai.minutes) && ai.minutes >= 1 && ai.minutes <= 720
        ? ai.minutes
        : parseInt(time)),
    zone: { sweet: 3, easy: 1, hard: 5, over: 4 }[id] || id,
    tired: q.tired || ai.tired === true,
  };
}
export function recommend(
  library,
  prefs,
  load = {},
  logs = [],
  { ignoreReadiness, levels, rider } = {},
) {
  const recent = logs.some(
    (l) =>
      Date.now() >= l.start &&
      Date.now() - l.start < 36 * 3600e3 &&
      (l.rpe >= 8 || l.ifVal >= 0.9),
  );
  // What the rider said after a ride of the last two days.
  const said = logs.find(
    (l) =>
      Date.now() >= l.start &&
      Date.now() - l.start < 48 * 3600e3 &&
      ["too_hard", "illness", "sleep"].includes(l.failureCauseCode),
  )?.failureCauseCode;
  const reason = prefs.tired
    ? "Tired today."
    : said
      ? said === "too_hard"
        ? "The last workout was too hard."
        : "Sick or slept badly lately."
      : load.shortSleep
        ? "Short sleep last night."
        : load.lowHrv
          ? "HRV is low today."
          : load.highRhr
            ? "Resting heart rate is high today."
            : load.tsb != null && load.tsb <= -15
              ? "Training has been hard lately."
              : recent
                ? "Hard ride in the last 36 hours."
                : "";
  const query = prefs.branches
    ? structuredClone(prefs)
    : parseQuery("z" + prefs.zone + " up to " + prefs.minutes + "min");
  delete query.lookup;
  const recovery = !!reason && !ignoreReadiness;
  if (recovery)
    for (const b of query.branches) {
      b.focus = [1];
      delete b.zoneTimes;
      delete b.title;
      b.intervals = [];
      b.terms = [];
      b.order = "";
      // A readiness suggestion may be shorter but cannot exceed available time.
      b.limits.minutes = {
        max: Math.min(
          60,
          b.limits.minutes?.max ?? 60,
          b.limits.minutes?.target ?? 60,
        ),
        openMax: b.limits.minutes?.openMax,
      };
      if (b.limits.ifVal) delete b.limits.ifVal.min;
      if (b.limits.tss) delete b.limits.tss.min;
    }
  const list = searchLibrary(library, query, { levels }).filter(
    (w) => w.ifVal <= 1.05 && !isTest(w) && suitsRider(w, rider, levels),
  );
  if(!recovery&&rider?.variety){
    const ranks=new Map(list.map((w,i)=>[w,i-3*preference(w,rider.variety)+fitEvidence(w,rider)*3]));
    list.sort((a,b)=>ranks.get(a)-ranks.get(b));
  }
  const readable = describeQuery(query) || "All workouts";
  return {
    reason,
    recovery,
    primaryId: list[0]?.id,
    backupId: list.find((w) => copyOf(w) !== copyOf(list[0]))?.id,
    matches: list.map((w) => w.id),
    zone: list[0]?.zone,
    intensityScale: 100,
    query,
    summary: readable,
  };
}
