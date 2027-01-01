/** Aero's own server. Also in public/privacypolicy.html, which Health Connect shows. */
export const HOME = "https://accounts-production-4ac6ff4e.up.railway.app";

/** Where riders create the keys for the services that Aero can use, who made the maps, and what
 * Aero does with the rider's data. */
export const keyPages: Record<string, string> = {
  Intervals: "https://intervals.icu/settings",
  Gemini: "https://aistudio.google.com/apikey",
  OpenAI: "https://platform.openai.com/api-keys",
  Anthropic: "https://platform.claude.com/settings/keys",
  OpenStreetMap: "https://www.openstreetmap.org/copyright",
  Privacy: HOME + "/privacy",
  Terms: HOME + "/terms",
};
