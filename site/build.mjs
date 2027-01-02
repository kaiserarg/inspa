// Builds the website into dist/: the home page, one page per docs/*.md, the search index, fonts and media.
// Every link and every picture is checked at the end, so a page that points nowhere fails the build.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";
import { build as buildSample } from "vite";
import { SAMPLES } from "./embed/rules.js";
import { embed } from "./embed/vite.config.mjs";
import { ABOUT, docData, homeData, llms, plainMarkdown, robots } from "./machines.mjs";
import { menuOf } from "./menu.mjs";
import { forVersion, VERSION, withDownloads } from "./release.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const BRAND = join(HERE, "../brand");
const OUT = join(HERE, "dist");
const at = (...parts) => join(HERE, ...parts);
const read = (...parts) => readFileSync(at(...parts), "utf8");
const require = createRequire(import.meta.url);

/** Where the site is served. The deploy passes the real address, which GitHub gives as http until its certificate is there. */
const SITE_URL = `${(process.env.SITE_URL || "https://inspa.app").replace(/^http:/, "https:").replace(/\/+$/, "")}/`;
const REPO = "https://github.com/kaiserarg/inspa";
/** Opens sign-in, or your shared links when you are signed in. Accounts are by invitation. Only the docs link to it. */
const CLOUD = "https://cloud.inspa.app/";

/** The docs' sections, in reading order. Each file names its own and its place in it, above its title. */
const SECTIONS = ["Start here", "Design", "Your design system", "Work with your team", "Your AI", "Reference"];

const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const plain = (html) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const slug = (text) =>
  plain(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const fill = (template, values) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`The template asks for {{${key}}}, which has no value`);
    return values[key];
  });

/** A WebP's size in pixels, so its place on the page is held before it loads. */
function webpSize(file) {
  const b = readFileSync(file);
  const kind = b.toString("ascii", 12, 16);
  if (kind === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === "VP8X") return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (kind === "VP8L") {
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  throw new Error(`${file} is not a WebP`);
}

function film(name, label, root) {
  return `<div class="film"><video muted loop playsinline preload="none" width="2400" height="1500" poster="${root}media/${name}.webp" data-src="${root}media/${name}.mp4" data-small="${root}media/${name}-small.mp4" aria-label="${escape(label)}"></video><button class="film-toggle" type="button" aria-label="Play the film"><svg viewBox="0 0 16 16" aria-hidden="true"><path class="i-play" d="M5 3.2v9.6L12.6 8z"/><path class="i-pause" d="M4.5 3.5h2.4v9H4.5zM9.1 3.5h2.4v9H9.1z"/></svg></button></div>`;
}

/** Screenshots are taken at double density, so they show at half their pixel size. */
function shot(name, label, root) {
  const [w, h] = webpSize(at("media", `${name}.webp`));
  return `<img class="shot" src="${root}media/${name}.webp" width="${Math.round(w / 2)}" height="${Math.round(h / 2)}" loading="lazy" decoding="async" alt="${escape(label)}">`;
}

function renderDoc(file) {
  const [, head, body] =
    withDownloads(forVersion(read("docs", `${file}.md`), VERSION, file))
      .replaceAll("{{cloud}}", CLOUD)
      .match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  if (!head) throw new Error(`docs/${file}.md needs a title, a description, a section and an order at the top`);
  const meta = Object.fromEntries(head.split("\n").map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1).trim()]));
  const headings = [];
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        const id = slug(html);
        headings.push({ id, depth, text: plain(html) });
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}">${html}</a></h${depth}>\n`;
      },
      image({ href, text }) {
        const [kind, name] = href.split(":");
        return kind === "film" ? film(name, text, "../") : shot(href, text, "../");
      },
      paragraph({ tokens }) {
        const html = this.parser.parseInline(tokens);
        return tokens.length === 1 && tokens[0].type === "image" ? `<figure>${html}</figure>\n` : `<p>${html}</p>\n`;
      },
      blockquote({ tokens }) {
        return `<aside class="note">${this.parser.parse(tokens)}</aside>\n`;
      },
      table(token) {
        const row = (cells, tag) => `<tr>${cells.map((cell) => `<${tag}>${this.parser.parseInline(cell.tokens)}</${tag}>`).join("")}</tr>`;
        return `<div class="table" tabindex="0" role="group" aria-label="Table"><table>${token.header.some((cell) => cell.text) ? `<thead>${row(token.header, "th")}</thead>` : ""}<tbody>${token.rows.map((r) => row(r, "td")).join("")}</tbody></table></div>\n`;
      },
      code({ text }) {
        return `<div class="code"><button class="copy" type="button">Copy</button><pre tabindex="0"><code>${escape(text)}</code></pre></div>\n`;
      },
    },
  });
  // [[⌘K]] is a key.
  const html = marked.parse(body.replace(/\[\[(.+?)\]\](?!\])/g, "<kbd>$1</kbd>"));
  return { file, ...meta, body, html, headings };
}

/** The logo as parts the home page can move and recolor: the ink, the blue frame, its handles, the spiral and the name. */
function lockup() {
  let paths = 0;
  return readFileSync(join(BRAND, "inspa-logo.svg"), "utf8")
    .replace(/<svg [^>]*viewBox="([^"]+)"[^>]*><title>.*?<\/title>/, '<svg class="lockup" viewBox="$1" aria-hidden="true">')
    .replace(/<(path|rect) ([^>]*)>/g, (_, tag, rest) => {
      const kind = tag === "rect" ? (rest.includes('fill="none"') ? "blue" : "grip") : ["ink", "ink spiral", "word"][paths++];
      return `<${tag} class="${kind}" ${rest}>`;
    });
}

/** What Inspa works with. The logos in src/logos are from Simple Icons (CC0) and LobeHub Icons (MIT), in their own colors. */
const LOGOS = {
  frameworks: [
    ["react", "React", "#087ea4"],
    ["vite", "Vite", "#9135ff"],
    ["nextjs", "Next.js"],
    ["reactrouter", "React Router", "#ca4245"],
    ["remix", "Remix"],
    ["astro", "Astro", "#bc52ee"],
    ["tanstack", "TanStack"],
    ["webpack", "webpack", "#1c78c0"],
    ["html5", "HTML", "#e34f26"],
  ],
  ais: [
    ["claudecode", "Claude Code"],
    ["codex", "Codex"],
    ["opencode", "OpenCode"],
    ["openrouter", "OpenRouter"],
    ["zai", "Z.ai"],
    ["kimi", "Kimi"],
    ["deepseek", "DeepSeek"],
  ],
};
/** Four of the same list, so the row is wider than any screen and starts over without a jump. Only the first is read out. */
function logos(kind) {
  const items = LOGOS[kind].map(([file, name, color = "#1c1b18"]) => {
    const icon = read("src/logos", `${file}.svg`)
      .trim()
      .replace(/<title>.*?<\/title>/, "")
      .replace(/<svg [^>]*?viewBox="([^"]+)"[^>]*>/, `<svg viewBox="$1" fill="${color}" aria-hidden="true">`)
      .replaceAll('"currentColor"', `"${color}"`);
    return `<li>${icon}${name}</li>`;
  });
  return `<ul>${items.join("")}</ul>${`<ul aria-hidden="true">${items.join("")}</ul>`.repeat(3)}`;
}

const shell = read("src/shell.html");
function page({ path, title, description, body, bodyClass, root, head = "" }) {
  return fill(shell, {
    title: escape(title),
    description: escape(description),
    url: SITE_URL + path.replace(/index\.html$/, ""),
    site: SITE_URL,
    repo: REPO,
    body: body.replaceAll("{{repo}}", REPO).replaceAll("{{root}}", root),
    bodyClass,
    root,
    head,
  });
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "docs"), { recursive: true });
mkdirSync(join(OUT, "fonts"));
cpSync(at("media"), join(OUT, "media"), { recursive: true });
for (const file of ["site.css", "site.js", "home.css", "home.js", "sky.js", "download.js", "docs.js", "search.js", "open.js", "open-link.js"])
  cpSync(at("src", file), join(OUT, file));
for (const file of ["inspa-logo.svg", "inspa-logo-on-dark.svg", "favicon.svg"]) cpSync(join(BRAND, file), join(OUT, file));
for (const font of [
  "instrument-sans-latin-400-normal",
  "instrument-sans-latin-500-normal",
  "instrument-sans-latin-600-normal",
  "instrument-sans-latin-700-normal",
  "instrument-serif-latin-400-italic",
  "ibm-plex-mono-latin-400-normal",
]) {
  const family = font.slice(0, font.indexOf("-latin"));
  cpSync(join(dirname(require.resolve(`@fontsource/${family}/package.json`)), "files", `${font}.woff2`), join(OUT, "fonts", `${font}.woff2`));
}
// GitHub Pages would otherwise run the files through Jekyll.
writeFileSync(join(OUT, ".nojekyll"), "");

for (const sample of Object.keys(SAMPLES)) await buildSample(embed(sample));
const home = read("src/home.html")
  .replaceAll("{{downloads}}", withDownloads(read("src/downloads.html").trim()))
  .replace("{{lockup}}", lockup())
  .replace(/\{\{film:(\S+) (.+?)\}\}/g, (_, name, label) => film(name, label, ""))
  .replace(/\{\{logos:(\w+)\}\}/g, (_, kind) => logos(kind));
writeFileSync(
  join(OUT, "index.html"),
  // It has its own colors, so it is the same page in the dark.
  page({
    path: "index.html",
    title: "Inspa: visual editor and AI design tool for React apps",
    description: ABOUT,
    body: home,
    bodyClass: "home",
    head: `\n<link rel="stylesheet" href="home.css">${homeData({ site: SITE_URL, repo: REPO, version: VERSION })}`,
    root: "",
  })
    .replace("<html ", '<html data-theme="light" ')
    .replace(/<script>try.*<\/script>\n/, ""),
);

// Where every Download button leads: the files, and how to get past the warnings. Its colors are the home page's.
writeFileSync(
  join(OUT, "download.html"),
  page({
    path: "download.html",
    title: "Download Inspa for Mac and Windows",
    description: "Download Inspa for Mac or Windows, for free, and see how to install it.",
    body: withDownloads(read("src/download.html")),
    bodyClass: "download",
    head: '\n<link rel="stylesheet" href="home.css">',
    root: "",
  })
    .replace("<html ", '<html data-theme="light" ')
    .replace(/<script>try.*<\/script>\n/, ""),
);

// One page that every wrong address shows, however deep, so its links are absolute.
const base = new URL(SITE_URL).pathname;
writeFileSync(
  join(OUT, "404.html"),
  page({
    path: "404.html",
    title: "Page not found · Inspa",
    description: "This page doesn't exist.",
    body: read("src/404.html"),
    bodyClass: "lost",
    root: base,
  }),
);

// A pull request's link: open.html#owner/repo/pull/12. The script reads it, so it never reaches a server.
writeFileSync(
  join(OUT, "open.html"),
  page({
    path: "open.html",
    title: "Open in Inspa",
    description: "Open a pull request in Inspa.",
    body: read("src/open.html"),
    bodyClass: "lost",
    head: '\n<meta name="robots" content="noindex">\n<meta name="referrer" content="no-referrer">\n<script type="module" src="open.js"></script>',
    root: "",
  }),
);

const docs = new Map(
  readdirSync(at("docs"))
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => [f.slice(0, -3), renderDoc(f.slice(0, -3))]),
);
const sections = menuOf(SECTIONS, [...docs.values()]);
const order = sections.flatMap((s) => s.pages);

const markdownOf = (file) => plainMarkdown({ ...docs.get(file), site: SITE_URL });
const docShell = read("src/doc.html");
const search = [];
for (const [file, doc] of docs) {
  const menu = sections
    .map(
      (s) =>
        `<div class="menu-group"><h2>${s.title}</h2><ul>${s.pages
          .map((p) => `<li><a href="${p}.html"${p === file ? ' aria-current="page"' : ""}>${escape(docs.get(p).title)}</a></li>`)
          .join("")}</ul></div>`,
    )
    .join("");
  const toc = doc.headings.filter((h) => h.depth === 2 || h.depth === 3);
  const i = order.indexOf(file);
  const next = i >= 0 && order[i + 1] ? docs.get(order[i + 1]) : null;
  const previous = i > 0 ? docs.get(order[i - 1]) : null;
  const body = fill(docShell, {
    menu,
    title: escape(doc.title),
    description: escape(doc.description),
    content: doc.html,
    edit: `${REPO}/edit/main/site/docs/${file}.md`,
    toc:
      toc.length > 1 ? `<h2>On this page</h2><ul>${toc.map((h) => `<li class="d${h.depth}"><a href="#${h.id}">${escape(h.text)}</a></li>`).join("")}</ul>` : "",
    pager:
      (previous ? `<a class="prev" href="${previous.file}.html"><span>Previous</span>${escape(previous.title)}</a>` : "<span></span>") +
      (next ? `<a class="next" href="${next.file}.html"><span>Next</span>${escape(next.title)}</a>` : ""),
  });
  writeFileSync(
    join(OUT, "docs", `${file}.html`),
    page({
      path: `docs/${file}.html`,
      // `search` and `about` are for search results, where a page is read without the rest of the docs around it.
      title: `${doc.search ?? doc.title} · Inspa docs`,
      description: doc.about ?? doc.description,
      body,
      bodyClass: "docs",
      root: "../",
      head: `\n<link rel="alternate" type="text/markdown" href="${file}.md">${docData({ site: SITE_URL, file, title: doc.title, description: doc.about ?? doc.description })}`,
    }),
  );
  writeFileSync(join(OUT, "docs", `${file}.md`), markdownOf(file));
  if (i < 0) continue;
  // One entry for the page, one for each part of it.
  const parts = doc.html.split(/(?=<h[23] id=")/);
  search.push({ u: `${file}.html`, p: doc.title, h: "", x: `${doc.description} ${plain(parts[0].startsWith("<h") ? "" : parts[0])}` });
  for (const part of parts) {
    const id = part.match(/^<h[23] id="([^"]+)"/)?.[1];
    if (!id) continue;
    const end = part.indexOf("</a></h");
    search.push({ u: `${file}.html#${id}`, p: doc.title, h: plain(part.slice(0, end)), x: plain(part.slice(end).replace(/<button.*?<\/button>/g, "")) });
  }
}
writeFileSync(join(OUT, "docs/search.json"), JSON.stringify(search));

writeFileSync(
  join(OUT, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[
    "",
    "download.html",
    ...order.map((f) => (f === "index" ? "docs/" : `docs/${f}.html`)),
  ]
    .map((u) => `  <url><loc>${SITE_URL}${u}</loc></url>`)
    .join("\n")}\n</urlset>\n`,
);

writeFileSync(join(OUT, "robots.txt"), robots(SITE_URL));
writeFileSync(
  join(OUT, "llms.txt"),
  llms({ site: SITE_URL, repo: REPO, version: VERSION, sections: sections.map((s) => ({ title: s.title, pages: s.pages.map((p) => docs.get(p)) })) }),
);
writeFileSync(join(OUT, "llms-full.txt"), order.map(markdownOf).join("\n---\n\n"));

// The check: every relative link, picture and film exists, and so does the part of the page it points at.
const pages = ["index.html", "download.html", "404.html", "open.html", ...[...docs.keys()].map((f) => `docs/${f}.html`)];
const ids = new Map(pages.map((p) => [p, new Set([...readFileSync(join(OUT, p), "utf8").matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))]));
const broken = [];
for (const p of pages) {
  for (const [, link] of readFileSync(join(OUT, p), "utf8").matchAll(/ (?:href|src|poster|data-src|data-small)="([^"]*)"/g)) {
    if (/^(https?:|mailto:|data:)/.test(link)) continue;
    const [path, hash] = link.split("#");
    let target = p;
    if (path) target = path.startsWith("/") ? path.slice(base.length) : posix.normalize(posix.join(posix.dirname(p), path));
    if (target === "." || target === "" || target.endsWith("/")) target = posix.join(target, "index.html");
    if (!existsSync(join(OUT, target))) broken.push(`${p}: ${link}`);
    else if (hash && !ids.get(target)?.has(hash)) broken.push(`${p}: ${link} (no such part)`);
  }
}
if (broken.length) {
  console.error(`Broken links:\n  ${broken.join("\n  ")}`);
  process.exit(1);
}
console.log(`Built ${pages.length} pages into site/dist for ${SITE_URL}`);
