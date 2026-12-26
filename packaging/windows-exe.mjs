/** Gives Aero.exe its own icon and name. Until then it's Electron's program with a new file name, and
 * Windows takes the icon for the taskbar, the Start menu and shortcuts from inside the program.
 *
 * node packaging/windows-exe.mjs <Aero.exe> */
import { readFileSync, writeFileSync } from "node:fs";
import { Data, NtExecutable, NtExecutableResource, Resource } from "resedit";

const [file] = process.argv.slice(2);
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const program = NtExecutable.from(readFileSync(file));
const resources = NtExecutableResource.from(program);

const [group] = Resource.IconGroupEntry.fromEntries(resources.entries);
Resource.IconGroupEntry.replaceIconsForResource(
  resources.entries,
  group.id,
  group.lang,
  Data.IconFile.from(readFileSync("packaging/icon.ico")).icons.map((icon) => icon.data),
);

const [info] = Resource.VersionInfo.fromEntries(resources.entries);
const [language] = info.getAllLanguagesForStringValues();
info.setFileVersion(version);
info.setProductVersion(version);
info.setStringValues(language, {
  CompanyName: "Aero contributors",
  // Task Manager shows this one.
  FileDescription: "Aero Trainer",
  FileVersion: version,
  InternalName: "Aero",
  OriginalFilename: "Aero.exe",
  ProductName: "Aero Trainer",
  ProductVersion: version,
});
info.outputToResourceEntries(resources.entries);

resources.outputResource(program);
writeFileSync(file, Buffer.from(program.generate()));
