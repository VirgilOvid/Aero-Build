// The privacy policy and the terms, for a browser. Their text is in pages/, where GitHub shows
// it with all its changes.
import { readFile } from "node:fs/promises";

/** Who runs this server, and how to reach them: an email address or the address of a page. */
export type Owner = { name?: string | undefined; contact?: string | undefined };

const PAGES = ["privacy", "terms"];
const PROJECT = "https://github.com/VirgilOvid/Aero-Build";

const safe = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const line = (text: string) =>
  safe(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[(.+?)\]\(((?:https:\/\/|mailto:|\/)[^\s)]+)\)/g, '<a href="$2">$1</a>');

/** As much Markdown as the pages use: titles, paragraphs, lists, bold text and links. */
export const toHtml = (text: string) =>
  text
    .trim()
    .split(/\n{2,}/)
    .map((part) => {
      const [, marks, title] = /^(#{1,2}) (.+)$/.exec(part) ?? [];
      if (marks) return `<h${marks.length}>${line(title!)}</h${marks.length}>`;
      if (part.startsWith("- ")) {
        const items = part.split("\n").map((item) => `<li>${line(item.replace(/^- /, ""))}</li>`);
        return `<ul>${items.join("")}</ul>`;
      }
      return `<p>${line(part.replaceAll("\n", " "))}</p>`;
    })
    .join("\n");

/** The same look as the app. */
const STYLE = `
body { margin: 0; background: #000; color: #fff; font: 17px/1.6 Inter, system-ui, "Segoe UI", Roboto, sans-serif; }
main { max-width: 680px; margin: 0 auto; padding: 40px 20px 80px; }
h1 { margin: 0 0 24px; padding-top: 20px; border-top: 4px solid #f64137; font-size: 34px; line-height: 1.2; }
h2 { margin: 44px 0 12px; font-size: 21px; }
p, li { color: #d1d1d1; }
li { margin: 8px 0; }
ul { padding-left: 20px; }
strong { color: #fff; }
a { color: #6ea2f7; }
`;

const page = (html: string) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${/<h1>(.+?)<\/h1>/.exec(html)![1]} · Aero</title>
<style>${STYLE}</style>
<main>
${html}
</main>
</html>
`;

/** All pages, by their path. */
export async function loadPages({ name, contact }: Owner = {}) {
  const reach = !contact
    ? `[the project on GitHub](${PROJECT}/issues). Everybody can read what is written there, so leave out personal details`
    : contact.includes("@")
      ? `[${contact}](mailto:${contact})`
      : `[${contact.replace("https://", "")}](${contact})`;
  const pages = new Map<string, string>();
  for (const path of PAGES) {
    const text = await readFile(new URL(`pages/${path}.md`, import.meta.url), "utf8");
    pages.set("/" + path, page(toHtml(text.replaceAll("{{owner}}", name || "the Aero project").replaceAll("{{contact}}", reach))));
  }
  return pages;
}
