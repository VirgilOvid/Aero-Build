import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const read = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));

/** The repository that built this package has its updates. See package_app.py. */
const repo: string = (() => {
  const { releases } = read(path.join(__dirname, "../../package.json"));
  return /^[\w.-]+\/[\w.-]+$/.test(releases) ? releases : "VirgilOvid/Aero-Build";
})();
export const releasesUrl = "https://github.com/" + repo + "/releases";
/** Only tests/installer.mjs uses another server. */
const local = process.env.AERO_TEST && process.env.AERO_RELEASES;
const api = (local || "https://api.github.com") + "/repos/" + repo + "/releases";
const files = (local || "https://github.com") + "/" + repo + "/releases/download/";

/** How Aero was installed: a folder by install-linux.sh, the .deb, Setup for Windows, or an
 * app in a folder on a Mac. */
export type Kind = "folder" | "deb" | "windows" | "mac";
export const assetNames: Record<Kind, string> = {
  folder: "Aero-Linux-x64.tar.gz",
  deb: "Aero-Linux-x64.deb",
  windows: "Aero-Setup-x64.exe",
  // The rider downloads the .dmg. This is the same app, easier to unpack.
  mac: `Aero-Mac-${process.arch}.zip`,
};

/** The .app that this executable is in. */
const macApp = (exe: string) => path.resolve(exe, "../../..");

// A portable copy must never silently replace another installation.
export function managedInstall(dest: string, exe: string) {
  const link = path.join(dest, "current");
  try {
    return (
      fs.lstatSync(link).isSymbolicLink() &&
      fs.realpathSync(path.join(link, "Aero")) === fs.realpathSync(exe)
    );
  } catch {
    return false;
  }
}

/** Nothing for a portable copy, which can't update itself. */
export function installKind(
  dest: string,
  exe: string,
  platform: string = process.platform,
  debList = "/var/lib/dpkg/info/aero-trainer.list",
): Kind | "" {
  if (platform === "win32")
    return fs.existsSync(path.join(path.dirname(exe), "Uninstall Aero.exe")) ? "windows" : "";
  if (platform === "darwin") {
    // Read-only: still in the .dmg, or macOS runs a fresh download from a hidden place.
    try {
      fs.accessSync(path.dirname(macApp(exe)), fs.constants.W_OK);
      return macApp(exe).endsWith(".app") ? "mac" : "";
    } catch {
      return "";
    }
  }
  if (platform !== "linux") return "";
  if (managedInstall(dest, exe)) return "folder";
  try {
    if (fs.readFileSync(debList, "utf8").split("\n").includes(fs.realpathSync(exe))) return "deb";
  } catch {}
  return "";
}

function version(tag: string) {
  const parts = /^v?(\d+)\.(\d+)\.(\d+)(?:-build\.(\d+))?$/.exec(tag);
  return parts?.slice(1).map((n) => Number(n || 1));
}

/** The tag of the newest release with this file, if it is newer. */
export function newerBuild(rows: any[], installed: string, name: string) {
  let best = version(installed);
  if (!best) throw Error("Unrecognized version");
  let latest = "";
  for (const row of rows) {
    const v = version(row.tag_name);
    if (!v || row.draft || !row.assets?.some((a: any) => a.name === name && a.state === "uploaded"))
      continue;
    const i = v.findIndex((n, i) => n !== best![i]);
    if (i >= 0 && v[i] > best[i]) {
      best = v;
      latest = row.tag_name;
    }
  }
  return latest;
}

const ghEnv = () => ({ ...process.env, GH_PROMPT_DISABLED: "1" });

/** What GitHub says about the releases. A private repository needs a signed-in GitHub CLI.
 * Never read tokens or pass Intervals.icu or coach credentials. */
async function ask(url: string, signal: AbortSignal) {
  let status = 0;
  try {
    const response = await fetch(url, {
      headers: { accept: "application/vnd.github+json" },
      redirect: "error",
      signal,
    });
    if (response.ok) return await response.json();
    status = response.status;
  } catch (err) {
    signal.throwIfAborted();
    if (local) throw err;
  }
  if (!local)
    try {
      const { stdout } = await run(
        "gh",
        ["api", "--hostname", "github.com", url.replace("https://api.github.com/", "")],
        { env: ghEnv(), signal, maxBuffer: 4 * 1024 * 1024 },
      );
      return JSON.parse(stdout);
    } catch {
      signal.throwIfAborted();
    }
  throw Error([401, 403, 404].includes(status) ? "No access" : "Offline");
}

export async function checkUpdate(installed: string, name: string) {
  try {
    const rows = await ask(api + "?per_page=100", AbortSignal.timeout(15000));
    return { latest: newerBuild(rows, installed, name) };
  } catch (err) {
    return {
      error:
        (err as Error).message === "No access"
          ? "GitHub refused the check. Try again later, or open Releases."
          : "Could not check for updates. Check the connection and try again.",
    };
  }
}

/** The tag of this build. A build without one only knows its version. `resources` is the
 * folder with the app's own package.json. */
export function installedRelease(
  dir: string,
  appVersion: string,
  resources = path.join(dir, "resources/app"),
) {
  const tags = [
    () => fs.readFileSync(path.join(dir, ".release-tag"), "utf8").trim(),
    () => read(path.join(resources, "package.json")).release,
  ];
  for (const tag of tags)
    try {
      const found = String(tag());
      if (version(found) && found.replace(/^v/, "").split("-")[0] === appVersion) return found;
    } catch {}
  return appVersion;
}

export function releaseAsset(row: any, expectedTag: string, name: string) {
  if (!version(expectedTag) || row?.tag_name !== expectedTag || row.draft)
    throw Error("Release changed");
  const asset = row.assets?.find((a: any) => a.name === name);
  if (
    asset?.state !== "uploaded" ||
    !/^sha256:[a-f0-9]{64}$/.test(asset.digest) ||
    !Number.isSafeInteger(asset.size) ||
    asset.size <= 0
  )
    throw Error("Missing release digest");
  return { size: Number(asset.size), digest: String(asset.digest) };
}

type Asset = ReturnType<typeof releaseAsset>;

export async function verify(file: string, asset: Asset) {
  if (fs.statSync(file).size !== asset.size) throw Error("Incomplete download");
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  if ("sha256:" + hash.digest("hex") !== asset.digest) throw Error("Digest mismatch");
}

function checkPackage(exe: string, resources: string, tag: string) {
  const meta = read(path.join(resources, "package.json"));
  if (meta.name !== "aero-trainer" || meta.version !== tag.replace(/^v/, "").split("-")[0])
    throw Error("Wrong package");
  fs.accessSync(exe, fs.constants.X_OK);
  fs.accessSync(path.join(resources, "service/AeroService"), fs.constants.X_OK);
  fs.accessSync(path.join(resources, "shell/desktop/main.js"), fs.constants.R_OK);
}

export async function verifyAndExtract(folder: string, tag: string, asset: Asset) {
  const file = path.join(folder, assetNames.folder);
  await verify(file, asset);
  await run(
    "tar",
    ["-xzf", file, "--no-same-owner", "--no-same-permissions", "-C", folder, "Aero"],
    { timeout: 120000, env: { ...process.env, TAR_OPTIONS: "" } },
  );
  const dir = path.join(folder, "Aero");
  checkPackage(path.join(dir, "Aero"), path.join(dir, "resources/app"), tag);
  fs.writeFileSync(path.join(dir, ".release-tag"), tag, { flag: "wx" });
  fs.unlinkSync(file);
}

/** The new .app in the download folder. */
const nextApp = (folder: string, exe: string) =>
  path.join(folder, "new", path.basename(macApp(exe)));

async function verifyAndUnpack(folder: string, tag: string, asset: Asset) {
  const exe = process.execPath;
  const file = path.join(folder, assetNames.mac);
  await verify(file, asset);
  const out = path.join(folder, "new");
  await run("ditto", ["-x", "-k", file, out], { timeout: 120000 });
  // A rider can rename the app. The new one keeps that name.
  const [name] = fs.readdirSync(out).filter((x) => x.endsWith(".app"));
  if (!name) throw Error("Wrong package");
  const next = nextApp(folder, exe);
  fs.renameSync(path.join(out, name), next);
  const contents = path.join(next, "Contents");
  checkPackage(path.join(contents, "MacOS", path.basename(exe)), path.join(contents, "Resources/app"), tag);
  await run("codesign", ["--verify", "--deep", "--strict", next], { timeout: 120000 });
  fs.unlinkSync(file);
}

export function updateFailure(err: unknown) {
  // Avoid exposing CLI output or signed download URLs in the renderer.
  const e = err as NodeJS.ErrnoException & { stderr?: string };
  if (e.code === "ENOSPC" || e.stderr?.includes("No space left on device"))
    return "Free some disk space, then try the download again.";
  if (e.code === "ENOENT" && e.syscall === "spawn tar")
    return "Install tar to unpack the Linux update.";
  if (
    ["Incomplete download", "Digest mismatch", "Missing release digest", "Wrong package"].includes(
      e.message,
    )
  )
    return "Update verification failed. Check for updates again before retrying.";
  return "Could not download the update. Check the connection, then retry.";
}

async function download(tag: string, name: string, folder: string, signal: AbortSignal) {
  const response = await fetch(files + tag + "/" + name, { signal });
  if (response.ok && response.body) {
    const body = Readable.fromWeb(response.body as any);
    return pipeline(body, fs.createWriteStream(path.join(folder, name), { flags: "wx" }), { signal });
  }
  if (local || response.status !== 404) throw Error("Download failed");
  // A private repository
  await run(
    "gh",
    ["release", "download", tag, "--repo", "github.com/" + repo, "--pattern", name, "--dir", folder],
    { env: ghEnv(), signal },
  );
}

// The renderer cannot supply a URL, path or shell command. Recheck the tag
// against GitHub before downloading and pin the digest before using the file.
/** Downloads into a new folder in `dest`, and returns that folder. */
export async function stageRelease(kind: Kind, dest: string, tag: string, signal: AbortSignal) {
  if (!version(tag)) throw Error("Invalid release");
  const name = assetNames[kind];
  const row = await ask(
    api + "/tags/" + tag,
    AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  );
  const asset = releaseAsset(row, tag, name);
  fs.mkdirSync(dest, { recursive: true });
  const folder = fs.mkdtempSync(path.join(dest, ".download-"));
  try {
    await download(tag, name, folder, AbortSignal.any([signal, AbortSignal.timeout(1800000)]));
    if (kind === "folder") await verifyAndExtract(folder, tag, asset);
    else if (kind === "mac") await verifyAndUnpack(folder, tag, asset);
    else await verify(path.join(folder, name), asset);
    signal.throwIfAborted();
    return folder;
  } catch (err) {
    fs.rmSync(folder, { recursive: true, force: true });
    throw err;
  }
}

/** Setup waits until Aero has closed, replaces it and opens it again. */
export function runSetup(folder: string) {
  const setup = spawn(
    path.join(folder, assetNames.windows),
    ["--updated", "/S", "--force-run"],
    { detached: true, stdio: "ignore" },
  );
  return new Promise<void>((done, failed) => {
    setup.once("error", failed);
    setup.once("spawn", () => {
      setup.unref();
      done();
    });
  });
}

/** Linux asks for the password. A rebuild can have the same version, so it reinstalls. */
export async function installDeb(folder: string) {
  try {
    await run(
      "pkexec",
      ["apt-get", "install", "--yes", "--reinstall", path.join(folder, assetNames.deb)],
      { maxBuffer: 16 * 1024 * 1024 },
    );
  } catch (err) {
    const { code } = err as { code?: string | number };
    // 126 and 127: the password window was closed, or there was none.
    throw Error(
      code === 126 || code === 127
        ? "Linux needs a password to update Aero."
        : code === "ENOENT"
          ? "Install pkexec (polkit), or install the new .deb from Releases."
          : "Linux could not install the update. Install the new .deb from Releases.",
    );
  }
}

/** Puts the new .app where the old one is. The old one waits in the download folder, because
 * it is still running. The next start removes it. */
export function replaceApp(exe: string, folder: string, reopen: (app: string) => void) {
  const app = macApp(exe);
  const next = nextApp(folder, exe);
  const old = path.join(folder, "old.app");
  fs.accessSync(next);
  fs.renameSync(app, old);
  try {
    fs.renameSync(next, app);
    reopen(app);
  } catch (err) {
    if (fs.existsSync(app)) fs.renameSync(app, next);
    fs.renameSync(old, app);
    throw err;
  }
}

/** Opens Aero as the Finder does, once this one has closed. macOS then ties its permissions
 * to the new app instead of to the process that started it. */
export function reopenApp(app: string) {
  const script = 'while kill -0 "$0" 2>/dev/null; do sleep 0.2; done; exec open "$1"';
  spawn("/bin/sh", ["-c", script, String(process.pid), app], {
    detached: true,
    stdio: "ignore",
  }).unref();
}

export function activateRelease(
  dest: string,
  exe: string,
  folder: string,
  restart: (exe: string) => void,
) {
  if (!managedInstall(dest, exe)) throw Error("Installation changed");
  const current = path.join(dest, "current");
  const previous = fs.readlinkSync(current);
  const id = randomUUID();
  const next = path.join(dest, "version-" + id);
  const link = path.join(dest, ".current-" + id);
  const staged = path.join(folder, "Aero");
  const replace = (target: string) => {
    fs.symlinkSync(target, link);
    fs.renameSync(link, current);
  };
  fs.renameSync(staged, next);
  try {
    replace(next);
    try {
      restart(path.join(next, "Aero"));
    } catch (err) {
      replace(previous);
      throw err;
    }
  } catch (err) {
    if (managedInstall(dest, exe)) fs.renameSync(next, staged);
    throw err;
  } finally {
    fs.rmSync(link, { force: true });
  }
}
