import { writeFileSync } from "node:fs";
writeFileSync(
  "shell/package.json",
  JSON.stringify({ type: "commonjs" }) + "\n",
);
