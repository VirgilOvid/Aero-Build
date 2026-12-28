// Run node tests/variety-report.mjs > report.html for a visual audit of the actual generator.
import { generate, signature } from "../compose.mjs";
import { workout } from "../training.mjs";
const rows = generate(workout, { kind: "sweet", min: 60 });
const unique = new Set(rows.map((w) => signature(w).replaceAll(/r\d+/g, "")));
const chart = (w) => {
  let x = 0;
  const points = w.intervals
    .map((b) => {
      const start = x;
      x += b.durationSec;
      return "L" + start + " " + (105 - b.pctFtp) + " H" + x;
    })
    .join(" ");
  return (
    "<article><strong>" +
    w.styleName +
    "</strong><span>" +
    w.brief.split(" · ")[0] +
    '</span><svg viewBox="0 0 3600 105" preserveAspectRatio="none" role="img" aria-label="' +
    w.styleName +
    " " +
    w.brief +
    '"><path fill="var(--chart-1,#2384ba)" d="M0 105 ' +
    points +
    ' V105Z"/><path stroke="currentColor" opacity=".6" stroke-dasharray="36 22" stroke-width="1" d="M0 5H3600"/></svg></article>'
  );
};
console.log(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Aero workout audit</title><style>
body{font:14px/1.45 var(--font-sans,system-ui);color:var(--foreground,#193348);background:var(--background,#fff);margin:12px}
h2{font-size:17px;margin:0}p{margin:4px 0 12px;color:var(--muted-foreground,#657788)}
main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 22px}
span{float:right;font-size:12px}svg{display:block;width:100%;height:52px;margin-top:3px}article{border-bottom:1px solid var(--border,#cad4da)}
@media(max-width:500px){main{grid-template-columns:1fr}}
</style><h2>Sweet spot · 60 minutes</h2><p>${unique.size} distinct main sets ignoring rest length. Dashed line marks FTP.</p><main>${rows.map(chart).join("")}</main></html>`);
