import { forgetCodes } from "./accounts.ts";
import { createApp, logError } from "./app.ts";
import { connect, migrate } from "./database.ts";
import { keepFault, ownFault, tellFaults } from "./faults.ts";
import { createSeal } from "./logins.ts";
import { createSend } from "./mail.ts";
import { loadPages } from "./pages.ts";

const { DATABASE_URL, RESEND_API_KEY, MAIL_FROM, LOGIN_SECRET, QUOTA_MB, OWNER_NAME, OWNER_CONTACT, FAULTS_TO, PORT = "8080" } =
  process.env;
const VERSION = process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) ?? "";
if (!DATABASE_URL) throw Error("Set DATABASE_URL");

const db = connect(DATABASE_URL);
// A connection that isn't in use can end. The pool opens another one.
db.on("error", (error) => console.error("Database:", error.message));
const added = await migrate(db);
if (added.length) console.log("Database updated:", added.join(", "));

const send = RESEND_API_KEY && MAIL_FROM ? createSend(RESEND_API_KEY, MAIL_FROM) : undefined;
if (!send) console.log("No RESEND_API_KEY and MAIL_FROM: nobody can create an account");
const seal = LOGIN_SECRET ? createSeal(LOGIN_SECRET) : undefined;
if (!seal) console.log("No LOGIN_SECRET: the Intervals.icu login stays on each device");
if (!OWNER_NAME || !OWNER_CONTACT) console.log("No OWNER_NAME and OWNER_CONTACT: the privacy policy names nobody");
if (!send || !FAULTS_TO) console.log("No FAULTS_TO: new errors are only in the database");
setInterval(() => {
  const failed = (error: Error) => console.error("Every hour:", error.message);
  // The address of someone who asked for a code and never used it.
  forgetCodes(db).catch(failed);
  if (send && FAULTS_TO) tellFaults(db, send, FAULTS_TO, Date.now()).catch(failed);
}, 3600_000).unref();
const server = createApp(db, {
  send,
  seal,
  log(message, error) {
    logError(message, error);
    // Without the database, the log has it.
    keepFault(db, ownFault(error, VERSION), Date.now()).catch(() => {});
  },
  pages: await loadPages({ name: OWNER_NAME, contact: OWNER_CONTACT }),
  ...(QUOTA_MB ? { quota: Number(QUOTA_MB) * 1e6 } : {}),
});
server.listen(Number(PORT), () => console.log("Listening on", PORT));

process.on("SIGTERM", () => {
  server.close(() => void db.end());
  server.closeIdleConnections();
});
