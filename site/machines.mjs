// What search engines and AI assistants read: structured data in the pages, robots.txt, llms.txt (https://llmstxt.org)
// and each docs page as Markdown. It says the same as the pages people see, and nothing more.

/** One sentence that says what Inspa is, in the words people search for. */
export const ABOUT =
  "Inspa is a visual editor and AI design tool for React, Next.js, Vite and Tailwind CSS apps. Your running app is the canvas, and what you change there is the code.";

/** Structured data for a page's head. A "<" in it can't end the script. */
export const jsonLd = (data) =>
  `\n<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", ...data }).replaceAll("<", "\\u003c")}</script>`;

export const homeData = ({ site, repo, version }) =>
  jsonLd({
    "@graph": [
      { "@type": "WebSite", "@id": `${site}#website`, name: "Inspa", url: site, description: ABOUT, inLanguage: "en" },
      {
        "@type": "SoftwareApplication",
        "@id": `${site}#inspa`,
        name: "Inspa",
        url: site,
        description: ABOUT,
        applicationCategory: "DesignApplication",
        operatingSystem: "Windows, macOS 12 or later",
        softwareVersion: version,
        downloadUrl: `${site}docs/install.html`,
        image: `${site}media/social.jpg`,
        screenshot: `${site}media/app-overview.webp`,
        license: `${repo}/blob/main/LICENSE`,
        sameAs: [repo],
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
      },
    ],
  });

export const docData = ({ site, file, title, description }) => {
  const url = `${site}docs/${file === "index" ? "" : `${file}.html`}`;
  const crumb = (position, name, item) => ({ "@type": "ListItem", position, name, item });
  return jsonLd({
    "@graph": [
      {
        "@type": "TechArticle",
        headline: title,
        description,
        url,
        inLanguage: "en",
        about: { "@id": `${site}#inspa` },
        isPartOf: { "@id": `${site}#website` },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [crumb(1, "Inspa", site), crumb(2, "Docs", `${site}docs/`), ...(file === "index" ? [] : [crumb(3, title, url)])],
      },
    ],
  });
};

/** A docs page's own Markdown as plain Markdown: a title on top, whole addresses, keys as text. Code stays as it is. */
export function plainMarkdown({ title, description, body, site }) {
  const text = body
    .split(/(```[\s\S]*?```)/)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(/!\[([^\]]*)\]\((?:film:)?([\w-]+)\)/g, (_, label, name) => `![${label}](${site}media/${name}.webp)`)
            .replace(/\]\(([\w-]+)\.html(#[\w-]+)?\)/g, (_, page, part = "") => `](${site}docs/${page}.md${part})`)
            .replace(/\[\[(.+?)\]\](?!\])/g, "$1"),
    )
    .join("");
  return `# ${title}\n\n> ${description}\n\n${text.trim()}\n`;
}

/** llms.txt: what Inspa is, and where to read on. `sections` are the docs' menu. */
export const llms = ({ site, repo, version, sections }) => `# Inspa

> ${ABOUT}

Inspa is a desktop app for Windows and Mac, made for product designers and design engineers. Version ${version} is the newest download.

- It opens an app you already have and shows all its pages live on one canvas. There is no separate design file.
- You change a page by hand, or ask your own AI in the chat. Each change is written to the app's own code.
- You hand the work over as a pull request, a patch or a zip.
- It is free and source-available under the Functional Source License. Each release becomes Apache 2.0 after two years.
- It needs no Inspa account and sends no analytics. Inspa Cloud, which keeps designs at a link, is optional.

${sections.map((s) => `## ${s.title}\n\n${s.pages.map((p) => `- [${p.title}](${site}docs/${p.file}.md): ${p.description}`).join("\n")}`).join("\n\n")}

## Optional

- [All docs in one file](${site}llms-full.txt)
- [Source code](${repo})
- [Releases](${repo}/releases)
`;

export const robots = (site) => `User-agent: *\nAllow: /\n\nSitemap: ${site}sitemap.xml\n`;
