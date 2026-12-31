import { BrowserWindow, session } from "electron";

// Only known transport actions cross into the unprivileged Plex partition.
export const actions = [
  "playPause",
  "left",
  "right",
  "up",
  "down",
  "mute",
  "subs",
  "previous",
  "next",
  "back",
  "pauseMedia",
  "resumeMedia",
];
export function allowed(url: string) {
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" &&
      (u.hostname === "plex.tv" || u.hostname.endsWith(".plex.tv"))
    );
  } catch {
    return false;
  }
}
export function createPlayer() {
  const profile = session.fromPartition("persist:aero-plex");
  profile.setPermissionRequestHandler((_w, _permission, cb) => cb(false));
  profile.setPermissionCheckHandler(() => false);
  const win = new BrowserWindow({
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#080a10",
    title: "Aero Media",
    webPreferences: {
      session: profile,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  function restrict(web: Electron.WebContents) {
    web.on("will-navigate", (event, url) => {
      if (!allowed(url)) event.preventDefault();
    });
    web.setWindowOpenHandler(({ url }) =>
      allowed(url)
        ? {
            action: "allow",
            overrideBrowserWindowOptions: {
              autoHideMenuBar: true,
              webPreferences: {
                session: profile,
                sandbox: true,
                contextIsolation: true,
                nodeIntegration: false,
              },
            },
          }
        : { action: "deny" },
    );
    web.on("did-create-window", (child) => restrict(child.webContents));
  }
  restrict(win.webContents);
  return win;
}

// Function is serialized into Plex with no Node or IPC privileges.
function transport(action: string) {
  const videos = Array.from(
    document.querySelectorAll<HTMLVideoElement>("video,audio"),
  ).filter((v) => v.currentSrc || v.srcObject);
  const video = videos.find((v) => !v.paused) ?? videos[0];
  const playing = video && !video.paused;
  if (!video) return { error: "Choose a title in Plex first" };
  switch (action) {
    case "pauseMedia":
      video.pause();
      break;
    case "resumeMedia":
    case "playPause":
      if (action === "playPause" && playing) video.pause();
      else
        return video
          .play()
          .then(() => ({ playing: true }))
          .catch(() => ({ error: "Press play in Plex to allow playback" }));
      break;
    case "up":
    case "down":
      video.muted = false;
      video.volume = Math.max(
        0,
        Math.min(1, video.volume + (action === "up" ? 0.05 : -0.05)),
      );
      break;
    case "left":
    case "right":
      video.currentTime = Math.max(
        0,
        Math.min(
          video.duration || Infinity,
          video.currentTime + (action === "right" ? 15 : -15),
        ),
      );
      break;
    case "mute":
      video.muted = !video.muted;
      break;
    case "subs": {
      const track = video.textTracks[0];
      if (!track) return { error: "Select a subtitle track in Plex" };
      track.mode = track.mode === "showing" ? "disabled" : "showing";
      break;
    }
    case "next":
    case "previous":
    case "back": {
      const button = Array.from(document.querySelectorAll("button")).find(
        (el) =>
          (el.ariaLabel || el.title || "").toLowerCase().startsWith(action),
      );
      if (!button) return { error: "Plex does not expose this action here" };
      button.click();
      break;
    }
  }
  return {
    playing: !video.paused,
    position: video.currentTime,
    duration: video.duration,
    volume: video.muted ? 0 : video.volume,
  };
}
export async function control(win: BrowserWindow, action: string) {
  if (!actions.includes(action)) throw Error("Unknown transport action");
  return win.webContents.executeJavaScript(
    "(" + transport.toString() + ")(" + JSON.stringify(action) + ")",
    true,
  );
}
export function badge(win: BrowserWindow, text: string) {
  if (win.isDestroyed()) return;
  win.webContents
    .executeJavaScript(
      `(()=>{
 const id='aero-control-indicator';document.getElementById(id)?.remove();
 const b=document.createElement('div');b.id=id;b.textContent=${JSON.stringify(text)};
 b.style.cssText='pointer-events:none;position:fixed;top:6%;left:50%;transform:translateX(-50%);z-index:2147483647;color:#fff;font:700 18px sans-serif;padding:15px 26px;background:#000000eb;border:2px solid ${text.includes("Media") ? "#ffb224" : "#288bff"}';
 (document.fullscreenElement||document.body).append(b);setTimeout(()=>b.remove(),1700)})()`,
    )
    .catch(() => {});
}
