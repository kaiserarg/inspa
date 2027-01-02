// What search engines and AI assistants read on the website (site/machines.mjs).
import { expect, it } from "vitest";
import { docData, homeData, jsonLd, llms, plainMarkdown, robots } from "../site/machines.mjs";

const site = "https://example.test/";

it("writes a docs page as plain Markdown and leaves its code alone", () => {
  const body = "Press [[⌘K]]. See [export](export.html#pull-request).\n\n![A film](film:ask)\n\n```\n[[a]](b.html)\n```";
  expect(plainMarkdown({ title: "T", description: "D", body, site })).toBe(
    "# T\n\n> D\n\nPress ⌘K. See [export](https://example.test/docs/export.md#pull-request).\n\n![A film](https://example.test/media/ask.webp)\n\n```\n[[a]](b.html)\n```\n",
  );
});

it("makes structured data that parses and can't end its script", () => {
  const read = (html) => JSON.parse(html.match(/^\n<script type="application\/ld\+json">([\s\S]*)<\/script>$/)[1]);
  expect(jsonLd({ name: "</script>" })).not.toContain('"</script>"');
  expect(read(jsonLd({ name: "</script>" })).name).toBe("</script>");
  const app = read(homeData({ site, repo: "https://example.test/repo", version: "1.2.3" }))["@graph"][1];
  expect(app).toMatchObject({ "@type": "SoftwareApplication", softwareVersion: "1.2.3", offers: { price: 0 } });
  // Nobody has rated Inspa, so the site doesn't say so.
  expect(app).not.toHaveProperty("aggregateRating");
  const crumbs = (file) => read(docData({ site, file, title: "T", description: "D" }))["@graph"][1].itemListElement.map((c) => c.item);
  expect(crumbs("chat")).toEqual([site, `${site}docs/`, `${site}docs/chat.html`]);
  expect(crumbs("index")).toEqual([site, `${site}docs/`]);
});

it("lists every docs page in llms.txt, and names the sitemap in robots.txt", () => {
  const sections = [{ title: "Start here", pages: [{ file: "index", title: "Welcome", description: "Hello." }] }];
  expect(llms({ site, repo: "r", version: "1", sections })).toContain("## Start here\n\n- [Welcome](https://example.test/docs/index.md): Hello.\n");
  expect(robots(site)).toContain("Sitemap: https://example.test/sitemap.xml");
});
