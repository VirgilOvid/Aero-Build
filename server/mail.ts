// Emails go out through Resend's API. Railway's Hobby plan has no SMTP.
export type Mail = { to: string; subject: string; text: string };
export type Send = (mail: Mail) => Promise<void>;

export function createSend(key: string, from: string, url = "https://api.resend.com/emails"): Send {
  return async ({ to, subject, text }) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return void (await res.body?.cancel());
    // The message can quote the address, so only the kind of error gets into the log.
    const { name } = await res.json().catch(() => ({}));
    throw Error(`The email service answered ${res.status} ${name ?? ""}`);
  };
}

/** With MAIL_TO_LOG, the emails of a test copy are in its log instead. Never on the real server:
 * whoever reads that log could take over any account. */
export function chooseSend(env: NodeJS.ProcessEnv, log: (line: string) => void = console.log): Send | undefined {
  if (env.MAIL_TO_LOG) {
    if (env.RAILWAY_ENVIRONMENT_NAME === "production") throw Error("MAIL_TO_LOG is only for a test copy");
    return async ({ to, subject }) => log(`Email to ${to}: ${subject}`);
  }
  return env.RESEND_API_KEY && env.MAIL_FROM ? createSend(env.RESEND_API_KEY, env.MAIL_FROM) : undefined;
}

const IGNORE = "If you didn’t ask for this, ignore this email.";
const LASTS = "It works for 15 minutes.";

export const mails = {
  account: (code: string) => ({
    subject: `Your Aero code: ${code}`,
    text: `${code}\n\nType this code in Aero to create your account. ${LASTS}\n\n${IGNORE}`,
  }),
  password: (code: string) => ({
    subject: `Your Aero code: ${code}`,
    text: `${code}\n\nType this code in Aero to set a new password. ${LASTS}\n\n${IGNORE}`,
  }),
  // The app doesn't say that there is none. Only the owner of the address hears it.
  unknown: () => ({
    subject: "No Aero account with this address",
    text: `You asked for a new password, but this address has no Aero account. Try another address, or create an account in Aero.\n\n${IGNORE}`,
  }),
  changed: () => ({
    subject: "Your Aero password was changed",
    text: "Your other devices are signed out.\n\nIf this wasn’t you, choose “Forgot password?” in Aero right away.",
  }),
};
