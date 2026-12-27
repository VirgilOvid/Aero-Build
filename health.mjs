// What a note to the coach says about the rider's health. This comes before every other wish
// and before the AI: a workout is never the answer to chest pain or a fever. It knows common
// English words only, so the AI is asked about health too. A warning too many is better than
// one too few, and it goes away once the note says something else.

/** "doctor" is for signs that can be serious, "rest" for an illness, an injury or pain. */
export const HEALTH = {
  doctor: "This can be serious. Don’t ride today, and see a doctor first. If it’s happening now, call for emergency help.",
  rest: "Better rest today. A ride can make an illness or an injury worse. See a doctor if it doesn’t get better.",
};

const any = (...parts) => "(?:" + parts.join("|") + ")";
/** Up to `n` words between two others, but no "not", as in "my knee does not hurt". */
const gap = (n) => `(?: (?!(?:no|not|never|without|\\w+nt|stopped) )\\w+){0,${n}} `;

const pain = any("pains?", "painful", "hurt(?:s|ing)?", "ach(?:es?|ing|y)", "killing me", "swollen", "injur(?:y|ed)");
// A chest strap can be tight as well.
const chest = "chest(?! (?:and \\w+ )?(?:strap|belt|band|monitor|sensor|day|press|workout|infection|cold)\\b)";
const tight = any("tight(?:ness|ens)?", "pressure", "discomfort", "burn(?:s|ing)", "squeez(?:es|ing)");
const heart = "heart(?: ?beat| rate| rhythm)?(?: (?:is|was|feels|felt|has|been|keeps|kept|started|really|just|so|still|a|bit|all))* ";
const DOCTOR = [
  chest + gap(4) + any(pain, tight, "heav(?:y|iness)"),
  any(pain, tight, "heavy") + gap(7) + chest,
  "angina",
  "heart (?:attack|failure|problems?|conditions?|trouble)",
  // A hard ride should get the heart pounding.
  "(?<!\\b(?:gets?|getting|want|makes?) (?:my |the )?)" + heart + any("rac(?:es|ing)", "pound(?:s|ing)", "flutter(?:s|ing)?", "skip(?:s|ped|ping)?", "irregular", "erratic", pain),
  "(?:irregular|erratic|abnormal|skipped|skipping|missed|extra) (?:a )?(?:heart ?)?(?:beats?|heart rate|pulse|rhythm)",
  "palpitations?",
  "arr?h?yth?mia",
  "a ?fib",
  "faint(?:ed|ing|s)?",
  "pass(?:ed|ing)? out",
  "black(?:ed|ing) out",
  "lost consciousness",
  "collapsed",
  "dizz(?:y|iness)",
  "light ?headed(?:ness)?",
  "vertigo",
  "short(?:ness)? of breath",
  "breathless(?:ness)?",
  "(?:cant|cannot|couldnt|hard to|difficult to|struggl(?:e|ing) to) (?:breathe|catch my breath)",
  "(?:trouble|difficulty|problems?) breathing",
  "cough(?:s|ed|ing)?(?: up)? blood",
  "blood clots?",
  "concuss(?:ed|ion)",
  "(?:hit|banged|knocked) my head",
  "heat ?stroke",
  "heat exhaustion",
  "(?:had|having) a (?:mini )?stroke",
];

const part = any("knees?", "hips?", "necks?", "shoulders?", "ankles?", "foot", "feet", "leg", "achilles", "hamstrings?", "cal(?:f|ves)", "groin", "wrists?", "hands?", "elbows?", "arms?", "ribs?", "shins?", "tendons?", "spine", "stomach", "(?:my|lower|upper|bad) back");
const me = any("im", "am", "was", "been", "feel", "feeling", "felt", "got", "getting", "still", "home", "off", "so", "really", "bit", "little", "very", "pretty", "quite", "too");
const REST = [
  "fever(?:ish)?",
  "(?:have|had|got|with|running) a (?:\\w+ )?temperature",
  "chills",
  "(?:in)?flu(?:enza)?",
  "covid",
  "vomit(?:ed|ing)?",
  "(?:threw|throwing) up",
  "diarrh?o?ea",
  "food poisoning",
  "nause(?:a|ous|ated)",
  "(?:stomach|tummy) (?:bug|flu|virus|cramps?)",
  "upset stomach",
  "infections?",
  "bronchitis",
  "pneumonia",
  "strep",
  "antibiotics",
  "chest cold",
  "migraine",
  "unwell",
  "under the weather",
  "(?:not|dont|didnt) feel(?:ing)? (?:\\w+ )?well",
  "com(?:e|ing) down with",
  // "Sick of threshold" is no illness.
  me + " (?:sick(?! of\\b)|ill)",
  "sick (?:today|yesterday|since|this week)",
  "injur(?:y|ies|ed)",
  "sprained",
  "strained",
  "(?:pulled|tore|torn) (?:(?:a|my) )?(?:\\w+ )?(?:muscle|hamstring|calf|groin|quad|ligament|back)",
  "fractured?",
  "bro(?:ke|ken) (?:(?:a|my) )?(?:\\w+ )?(?:arm|wrist|hand|finger|ribs?|leg|foot|toe|ankle|bone|collar ?bone)",
  "tend[oi]nitis",
  "surgery",
  part + gap(4) + pain,
  pain + "(?: (?:in|on|under|behind|around|of|with|the|my|a|one|left|right|both|side))* " + part,
  "crashed my (?:\\w+ )?bike",
  "back (?:is |was |really |still )*" + pain,
  "(?:in|lots? of|bad|severe) pain(?! cave)",
];

/** Someone else, or a sign that isn't there. */
const not =
  any(
    "no",
    "not",
    "zero",
    "without",
    "arent",
    "isnt",
    "wasnt",
    "dont (?:have|feel)",
    "didnt have",
    "havent had",
    "(?:my|the|our|his|her) (?:\\w+ )?" +
      any("son", "daughter", "kids?", "child", "children", "baby", "wife", "husband", "partner", "girlfriend", "boyfriend", "mom", "mum", "dad", "mother", "father", "parents?", "friend", "colleagues?", "coworkers?", "dog", "cat"),
  ) + "(?: (?:is|are|was|has|had|have|got|gets|been|having|any|a|an|the|my|really|feeling|home))* ";
/** An illness that is over. Chest pain that has gone still needs a doctor. */
const past = any(not, "(?:recovered from|over|free of) (?:(?:a|the|my) )?");
const gone = "(?: (?:is|are|has|have|feels?|all|completely|fully|now|been))* (?:gone|healed|better|fine|over|cured)";

const find = (...parts) => new RegExp("\\b" + any(...parts) + "\\b", "g");
const doctor = find(...DOCTOR);
const noDoctor = find(not + any(...DOCTOR));
const rest = find(...REST);
const noRest = find(past + any(...REST), any(...REST) + gone);

/** "doctor", "rest", or "" when the note has nothing against a ride. */
export function healthOf(note) {
  const text = note
    .toLowerCase()
    // Without its apostrophe, "I'll" would be ill.
    .replace(/\bi['’]ll\b/g, "i will")
    .replace(/['’]/g, "")
    .replace(/\s*[^\w\s-]+\s*/g, " , ")
    .replace(/[\s-]+/g, " ");
  if (text.replace(noDoctor, ",").search(doctor) >= 0) return "doctor";
  return text.replace(noRest, ",").search(rest) >= 0 ? "rest" : "";
}
