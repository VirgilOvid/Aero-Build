// How Aero signs in to Intervals.icu: in the browser, without a secret in the app (OAuth with
// PKCE). docs/intervals.md says how to register Aero there.

/** Aero's number there, which isn't secret. While it's empty, riders paste their own API key. */
export const ICU_APP = "";
export const ICU_AUTHORIZE = "https://intervals.icu/oauth/authorize";
export const ICU_TOKEN = "https://intervals.icu/api/oauth/token";
/** Load activities and upload rides, fitness and sleep, planned workouts, and FTP and paces. */
export const ICU_SCOPE = "ACTIVITY:WRITE,WELLNESS:READ,CALENDAR:WRITE,SETTINGS:READ";

/** The only page that the apps open for it. */
export const isIcuLogin = (url: string) => String(url).startsWith(ICU_AUTHORIZE + "?");

/** What the vault has after a sign-in, in the place of the key. aero.py knows it too. */
const SIGNED = "oauth:";
export const signedIn = (key = "") => key.startsWith(SIGNED);
export const keyOf = (token: string) => SIGNED + token;
export const tokenOf = (key: string) => key.slice(SIGNED.length);
