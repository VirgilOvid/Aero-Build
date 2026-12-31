/** Packs what package_app.py made into an installer: Setup for Windows, a .deb for Debian and
 * Ubuntu, or a .dmg for a Mac. desktop/updates.ts installs newer ones from inside the app.
 *
 * "arm64" after the command makes the files for an Apple chip on an Intel Mac. */
import { copyFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "electron-builder";

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const arch = process.argv[2] || process.arch;
const { label, files, ...system } = {
  win32: {
    label: "Windows-x64",
    files: ["Aero-Setup-x64.exe"],
    x64: true,
    win: ["nsis"],
  },
  linux: {
    label: "Linux-x64",
    files: ["Aero-Linux-x64.deb"],
    x64: true,
    linux: ["deb"],
  },
  // The .zip is for updates.
  darwin: {
    label: "Mac-" + arch,
    files: [`Aero-Mac-${arch}.dmg`, `Aero-Mac-${arch}.zip`],
    [arch]: true,
    mac: ["dmg", "zip"],
  },
}[process.platform];
const mac = process.platform === "darwin";
const release = "release/v" + read("package.json").version;
const output = join(release, "installer");
const [artifactName] = files;
const app = join(release, label, "resources/app");

/** Electron for the other kind of Mac, with the checksum that came with the package. */
async function otherElectron() {
  const { downloadArtifact } = await import("@electron/get");
  return downloadArtifact({
    version: read("node_modules/electron/package.json").version,
    artifactName: "electron",
    platform: "darwin",
    arch,
    checksums: read("node_modules/electron/checksums.json"),
  });
}

await build({
  // Only the Mac's app needs more than new names, so electron-builder makes that one.
  ...(mac ? {} : { prepackaged: join(release, label) }),
  ...system,
  config: {
    ...(mac && {
      electronDist: arch === process.arch ? "node_modules/electron/dist" : await otherElectron(),
      asar: false,
      // Vite has packed what the app needs. False keeps node_modules out.
      beforeBuild: async () => false,
      files: ["**/*", "!service", "!service/**/*"],
      extraResources: [{ from: join(app, "service"), to: "app/service" }],
    }),
    appId: "app.aero.trainer",
    productName: "Aero Trainer",
    electronVersion: read("node_modules/electron/package.json").version,
    directories: { output, buildResources: "packaging", ...(mac && { app }) },
    extraMetadata: {
      author: "Aero contributors",
      description: "Indoor training, smart trainers and dual-screen Plex",
      homepage: "https://github.com/VirgilOvid/Aero-Build",
    },
    icon: "icon.png",
    publish: null,
    executableName: "Aero",
    mac: {
      icon: "packaging/icon.icns",
      category: "public.app-category.healthcare-fitness",
      artifactName: `Aero-Mac-${arch}.\${ext}`,
      // Signed without a certificate from Apple. Apple chips run nothing unsigned.
      identity: "-",
      hardenedRuntime: false,
      gatekeeperAssess: false,
      notarize: false,
      extendInfo: {
        NSBluetoothAlwaysUsageDescription: "Aero connects to trainers and sensors.",
      },
    },
    dmg: { title: "Aero", writeUpdateInfo: false },
    nsis: {
      artifactName,
      // For this user only, so neither Setup nor an update asks for an administrator.
      oneClick: true,
      perMachine: false,
      differentialPackage: false,
      // Rides, plan and profile stay when Aero is removed.
      deleteAppDataOnUninstall: false,
    },
    linux: {
      maintainer: "Aero contributors <noreply@github.com>",
      category: "Sports",
      synopsis: "Indoor cycling trainer",
      desktop: { entry: { Keywords: "Cycling;Bike;Training;ERG;Plex;", StartupWMClass: "aero-trainer" } },
    },
    deb: {
      artifactName,
      packageName: "aero-trainer",
      // Quick to test with. A release takes the time for a smaller file.
      compression: process.env.CI ? "xz" : "gz",
      // ANT+ sticks work without a command in the terminal.
      fpm: ["packaging/70-aero-ant.rules=/usr/lib/udev/rules.d/70-aero-ant.rules"],
    },
  },
});
for (const name of files) {
  copyFileSync(join(output, name), join(release, name));
  console.log(join(release, name));
}
rmSync(output, { recursive: true });
