export const releasesURL = "https://api.github.com/repos/VirgilOvid/Aero-Build/releases?per_page=100";
function version(tag) {
  const match = /^v(\d+)\.(\d+)\.(\d+)(?:-build\.(\d+))?$/.exec(tag);
  if (!match) return null;
  const nums = match.slice(1).map((v) => Number(v ?? 0));
  return nums.every(Number.isSafeInteger) ? nums : null;
}
function compare(a, b) {
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
export function chooseUpdate(releases, current, beta) {
  const installed = version("v" + current.version + "-build." + current.build);
  if (!installed || !Array.isArray(releases)) throw Error("Unable to read release information.");
  let best = installed,
    update = null;
  for (const release of releases) {
    if (!release || release.draft || (!beta && release.prerelease)) continue;
    const tag = release.tag_name;
    const next = version(tag);
    if (!next || compare(next, best) <= 0 || !Array.isArray(release.assets)) continue;
    const apk = release.assets.find((a) => a.name === "Aero-Android.apk" && a.state === "uploaded");
    if (
      !apk ||
      !/^sha256:[a-f0-9]{64}$/.test(apk.digest) ||
      !Number.isInteger(apk.size) ||
      apk.size <= 0 ||
      apk.size > 150000000
    )
      continue;
    best = next;
    update = {
      tag,
      hash: apk.digest.slice(7),
      size: apk.size,
      notes: String(release.body || "No release notes supplied.").slice(0, 12000),
      beta: !!release.prerelease,
    };
  }
  return update;
}
