// Signing in, and the rider's account: a sheet on Android, a panel on the desktop,
// and a step of the first start.
import React, { useEffect, useState } from "react";
import { account, useAccount } from "./account.mjs";
import { Sheet } from "./AndroidShell";
import { ask } from "./Ask.jsx";
import { useBack } from "./back.mjs";
import { Group, Row, Segments, Status, TextField } from "./Menu.jsx";
import { android } from "./platform.mjs";

const here = android ? "phone" : "computer";
const day = (time) => new Date(time).toLocaleDateString([], { month: "short", day: "numeric" });

export function when(last) {
  const minutes = Math.round((Date.now() - last) / 60000);
  if (!last) return "Not synced yet";
  if (minutes < 1) return "Synced just now";
  if (minutes < 60) return `Synced ${minutes} min ago`;
  return (
    "Synced " +
    (new Date(last).toDateString() === new Date().toDateString()
      ? new Date(last).toLocaleTimeString([], { timeStyle: "short" })
      : day(last))
  );
}

const LONG_ENOUGH = 10; // As on the server.
const EMPTY = { way: "in", password: "", code: "", agreed: false };

const Page = ({ name, children }) => (
  <button type="button" className="text-link" onClick={() => window.aero.openKeyPage(name).catch(() => {})}>
    {children}
  </button>
);

/** Without this, there is no account: it has heart rates and how the rider felt. */
function Agree({ checked, onChange }) {
  return (
    <div className="menu-row">
      <span className="menu-text">
        <span className="menu-label">
          Agree to <Page name="Terms">terms</Page> and <Page name="Privacy">privacy policy</Page>
        </span>
        <span className="menu-note">Workouts and heart rate are kept on Aero’s server. Age 16 or older</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        aria-label="Agree to terms and privacy policy"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );
}

/** Signing in, a new account or a new password: the page to show, and its button. New
 * accounts and passwords need a code that Aero emails. */
export function useSignIn() {
  const { email } = useAccount();
  const [form, setForm] = useState({ ...EMPTY, email });
  const [sent, setSent] = useState(false); // The code
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (email) setForm((old) => ({ ...old, email: old.email || email }));
  }, [email]);
  const { way, password, code, agreed } = form;
  const address = form.email.trim();
  function set(values) {
    setProblem("");
    setNote("");
    setForm((old) => ({ ...old, ...values }));
  }
  function open(way) {
    setSent(false);
    set({ way, password: "", code: "" });
  }
  async function run(work) {
    if (busy) return;
    setBusy(true);
    setProblem("");
    setNote("");
    try {
      await work();
    } catch (e) {
      setProblem(e.message);
    } finally {
      setBusy(false);
    }
  }
  const weak = () => {
    if (password.length < LONG_ENOUGH) throw Error(`Use a password of at least ${LONG_ENOUGH} characters`);
  };
  const sendCode = () =>
    run(async () => {
      if (way === "new") weak();
      try {
        await account.sendCode({ way, email: address });
      } catch (e) {
        // On to signing in, with what is there already.
        if (/has an account/.test(e.message)) setForm((old) => ({ ...old, way: "in" }));
        throw e;
      }
      if (sent) setNote("New code sent");
      setSent(true);
    });
  const signIn = () =>
    run(async () => {
      if (way !== "in") weak();
      const other = account.other(address);
      if (other && !(await ask(`Add rides to this account?\n\nThis ${here} has rides from ${other}.`, "Add"))) return;
      await account.signIn({ way, email: address, password, code, agreed });
      setSent(false);
      setForm((old) => ({ ...old, ...EMPTY }));
    });

  const fields = {
    way: (
      <Segments
        key="way"
        label="Account"
        value={way}
        options={[
          ["in", "I have one"],
          ["new", "New"],
        ]}
        onChange={open}
      />
    ),
    email: (
      <TextField
        key="email"
        label="Email"
        type="email"
        autoComplete="username"
        value={form.email}
        onChange={(email) => set({ email })}
      />
    ),
    password: (
      <TextField
        key="password"
        label={way === "forgot" ? "New password" : "Password"}
        note={way !== "in" && `${LONG_ENOUGH} characters or more`}
        type="password"
        autoComplete={way === "in" ? "current-password" : "new-password"}
        value={password}
        onChange={(password) => set({ password })}
        onEnter={way === "in" ? signIn : undefined}
      />
    ),
    agree: <Agree key="agree" checked={agreed} onChange={(agreed) => set({ agreed })} />,
    forgot: <Row key="forgot" label="Forgot password?" onClick={() => open("forgot")} />,
    code: (
      <TextField
        key="code"
        label="Code"
        note={`Emailed to ${address}`}
        autoComplete="one-time-code"
        inputMode="numeric"
        value={code}
        onChange={(code) => set({ code })}
      />
    ),
    again: <Row key="again" label="Send a new code" note="Look in the spam folder first" disabled={busy} onClick={sendCode} />,
  };
  const page =
    way === "in"
      ? {
          title: "Aero account",
          show: ["way", "email", "password", "forgot"],
          main: { label: busy ? "Signing in…" : "Sign in", run: signIn, disabled: !address || !password },
        }
      : !sent
        ? {
            title: way === "new" ? "Aero account" : "Forgot password?",
            show: way === "new" ? ["way", "email", "password", "agree"] : ["email"],
            hint: "Code by email",
            main: {
              label: busy ? "Sending…" : way === "new" ? "Continue" : "Send code",
              run: sendCode,
              disabled: !address || (way === "new" && (!password || !agreed)),
            },
            back: way === "forgot" ? () => open("in") : null,
          }
        : {
            title: "Check email",
            show: way === "new" ? ["code", "again"] : ["code", "password", "again"],
            main: {
              label: way === "new" ? (busy ? "Creating…" : "Create account") : busy ? "Saving…" : "Save and sign in",
              run: signIn,
              disabled: !code.trim() || !password,
            },
            back: () => {
              setSent(false);
              set({ code: "" });
            },
          };
  return {
    title: page.title,
    body: page.show.map((name) => fields[name]),
    status: problem || note || page.hint,
    main: { ...page.main, disabled: busy || page.main.disabled },
    back: page.back ?? null,
    /** "in", "new" or "forgot" */
    choose: open,
  };
}

/** One page of the account: its title, its rows, what to say, and its button. */
function useAccountPage() {
  const info = useAccount();
  const sign = useSignIn();
  const [page, setPage] = useState(""); // "password", "delete" or the account itself
  const [password, setPassword] = useState("");
  const [current, setCurrent] = useState("");
  const [devices, setDevices] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // "5 min ago" goes on, also when nothing happens.
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30000);
    return () => clearInterval(timer);
  }, []);
  function open(next) {
    setPage(next);
    setPassword("");
    setCurrent("");
    setMessage("");
  }
  const load = () => account.overview().then((data) => setDevices(data.devices));
  useEffect(() => {
    open("");
    setDevices([]);
    if (info.on) load().catch(() => {});
  }, [info.on, info.email]);
  async function run(work, done = "") {
    setBusy(true);
    setMessage("");
    try {
      await work();
      open("");
      setMessage(done);
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!info.on)
    return {
      ...sign,
      status:
        sign.status ||
        (sign.back ? "" : info.again ? "Sign in again to sync." : "Syncs rides, plan, profile and Intervals.icu"),
    };
  if (page === "password") {
    const save = () => run(() => account.changePassword(current, password), "Password changed");
    return {
      title: "Change password",
      back: () => open(""),
      body: (
        <>
          <TextField
            label="Current password"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={setCurrent}
          />
          <TextField
            label="New password"
            note={`${LONG_ENOUGH} characters or more`}
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
            onEnter={save}
          />
        </>
      ),
      status: message || "Signs out other devices",
      main: { label: busy ? "Saving…" : "Save", run: save, disabled: busy || !current || password.length < LONG_ENOUGH },
    };
  }
  if (page === "delete") {
    const close = () => run(() => account.close(password));
    return {
      title: "Delete account",
      back: () => open(""),
      body: (
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          onEnter={close}
        />
      ),
      status: message || "Rides stay on each device.",
      main: { label: busy ? "Deleting…" : "Delete account", run: close, disabled: busy || !password },
    };
  }
  return {
    title: "Aero account",
    body: (
      <>
        <Row
          label={info.email}
          note={
            info.busy ? (info.rides ? `Syncing… ${info.rides} rides` : "Syncing…") : when(info.last)
          }
        />
        {devices.map((device) => (
          <Row
            key={device.id}
            label={device.name}
            note={device.here ? `This ${here}` : "Last used " + day(device.seen)}
          >
            {!device.here && (
              <button
                type="button"
                className="menu-action"
                disabled={busy}
                onClick={() => run(() => account.remove(device.id).then(load))}
              >
                Sign out
              </button>
            )}
          </Row>
        ))}
        <Row label="Change password" disabled={busy} onClick={() => open("password")} />
        <Row
          label="Sign out"
          note={`Rides stay on this ${here}`}
          disabled={busy}
          onClick={() => run(() => account.signOut())}
        />
        <Row label="Delete account" tone="danger" disabled={busy} onClick={() => open("delete")} />
      </>
    ),
    status: message || (!info.busy && info.problem),
    main: { label: info.busy ? "Syncing…" : "Sync now", run: () => account.sync(), disabled: busy || info.busy },
  };
}

export function AccountSheet({ onClose }) {
  const { title, body, status, main, back } = useAccountPage();
  return (
    <Sheet
      label={title}
      onClose={onClose}
      footer={
        <button disabled={main.disabled} onClick={main.run}>
          {main.label}
        </button>
      }
    >
      <Back run={back} />
      <div className="menu-rows">{body}</div>
      <Status text={status} />
    </Sheet>
  );
}
/** After the sheet's own, so that it goes first. */
function Back({ run }) {
  useBack(!!run, run);
  return null;
}

export function AccountPanel() {
  const { title, body, status, main, back } = useAccountPage();
  return (
    <section aria-label="Aero account">
      <Group title={title}>{body}</Group>
      <Status text={status} />
      <div className="line">
        <button type="button" className="btn go" disabled={main.disabled} onClick={main.run}>
          {main.label}
        </button>
        {back && (
          <button type="button" className="btn" onClick={back}>
            Back
          </button>
        )}
      </div>
    </section>
  );
}
