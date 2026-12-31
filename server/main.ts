import { createApp } from "./app.ts";
import { connect, migrate } from "./database.ts";
import { createSeal } from "./logins.ts";
import { createSend } from "./mail.ts";

const { DATABASE_URL, RESEND_API_KEY, MAIL_FROM, LOGIN_SECRET, QUOTA_MB, PORT = "8080" } = process.env;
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
const server = createApp(db, {
  send,
  seal,
  ...(QUOTA_MB ? { quota: Number(QUOTA_MB) * 1e6 } : {}),
});
server.listen(Number(PORT), () => console.log("Listening on", PORT));

process.on("SIGTERM", () => {
  server.close(() => void db.end());
  server.closeIdleConnections();
});
