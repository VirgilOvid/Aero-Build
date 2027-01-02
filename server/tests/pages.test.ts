import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { loadPages, toHtml } from "../pages.ts";
import { start, type Aero } from "./aero.ts";

let aero: Aero;
before(async () => void (aero = await start({ pages: await loadPages() })));
after(() => aero.stop());

test("a browser gets the privacy policy and the terms, and nothing else", async () => {
  for (const [path, title] of [["/privacy", "Privacy policy"], ["/terms?from=app", "Terms"]] as const) {
    const res = await fetch(aero.base + path);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
    assert.match(res.headers.get("content-security-policy")!, /^default-src 'none'/);
    assert.match(html, new RegExp(`<title>${title} · Aero</title>[^]*<h1>${title}</h1>`));
    // No Markdown and no gap is left.
    assert.doesNotMatch(html.replace(/<style>[^]*<\/style>/, ""), /[*{}[\]]|^#|undefined/m);
    const head = await fetch(aero.base + path, { method: "HEAD" });
    assert.equal(head.headers.get("content-length"), String(Buffer.byteLength(html)));
    assert.equal(await head.text(), "");
  }
  assert.equal((await aero.call("POST", "/privacy", {})).status, 401);
  for (const path of ["/", "/privacy/", "/pages/privacy.md"]) assert.equal((await fetch(aero.base + path)).status, 401);
});

for (const service of ["intervals", "coros"]) test(`the way back from ${service} opens the app, and takes nothing else along`, async () => {
  const visit = async (query: string) => {
    const res = await fetch(aero.base + "/" + service + query);
    assert.deepEqual([res.status, res.headers.get("cache-control"), res.headers.get("referrer-policy")], [200, "no-store", "no-referrer"]);
    const html = await res.text();
    const [, url] = /<a href="([^"]+)">Back to Aero<\/a>/.exec(html)!;
    assert.ok(html.includes(`<meta http-equiv="refresh" content="0;url=${url}">`));
    return url;
  };
  assert.equal(await visit("?code=a.b-1%2F%3D&state=x_y"), `app.aero.trainer://${service}?code=a.b-1%2F%3D&amp;state=x_y`);
  assert.equal(await visit("?error=access_denied&other=1"), `app.aero.trainer://${service}?error=access_denied`);
  assert.equal(await visit(`?code=${encodeURIComponent('"><script>')}&state=a%20b`), `app.aero.trainer://${service}?`);
  assert.equal(await visit(""), `app.aero.trainer://${service}?`);
});

test("the pages name who runs the server", async () => {
  const page = async (owner: object) => (await loadPages(owner)).get("/privacy")!;
  const own = await page({ name: "Anna & Söhne", contact: "hello@example.com" });
  assert.match(own, /run by Anna &amp; Söhne\. For questions about your data: <a href="mailto:hello@example.com">hello@example.com<\/a>\./);
  assert.match(await page({ contact: "https://example.com/help" }), /<a href="https:\/\/example.com\/help">example.com\/help<\/a>/);
  assert.match(await page({}), /run by the Aero project\..*github\.com/);
});

test("only the Markdown of the pages gets through", () => {
  assert.equal(toHtml("# A\n\n- **b** & <i>\n- [c](/d)"), '<h1>A</h1>\n<ul><li><strong>b</strong> &amp; &lt;i&gt;</li><li><a href="/d">c</a></li></ul>');
  assert.equal(toHtml('[x](javascript:alert) "q"'), "<p>[x](javascript:alert) &quot;q&quot;</p>");
});
