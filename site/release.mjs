// The version people download. The website and its docs are about that one, not about what has landed since.
// After a release is published and its files download, change VERSION: the links and the docs follow it.

/** The newest public release, whose files the download buttons link to. */
export const VERSION = "0.2.29";

/** An installer's address. release.yml names the files. */
const file = (name) => `https://github.com/kaiserarg/inspa/releases/download/v${VERSION}/Inspa-${VERSION}-${name}`;

/** What a page writes as {{version}}, {{windows}}, {{mac-apple}} and {{mac-intel}}. */
export const DOWNLOADS = {
  version: VERSION,
  windows: file("windows-x64-setup.exe"),
  "mac-apple": file("macos-arm64.dmg"),
  "mac-intel": file("macos-x64.dmg"),
};
export const withDownloads = (text) => text.replace(/\{\{(version|windows|mac-apple|mac-intel)\}\}/g, (_, name) => DOWNLOADS[name]);

const atLeast = (version, other) => {
  const a = version.split(".").map(Number);
  const b = other.split(".").map(Number);
  const i = a.findIndex((n, at) => n !== b[at]);
  return i < 0 || a[i] > b[i];
};

/**
 * A docs page as it is for one version. `<!-- from 0.3.0 -->…<!-- end -->` shows from that version on, and
 * `<!-- before 0.3.0 -->…<!-- end -->` until then, in a line or around whole lines. They don't nest. One that isn't
 * closed, or is written another way, is an error, because its words would show in the wrong version.
 */
export function forVersion(markdown, version, page) {
  const text = markdown.replace(
    /<!-- (from|before) (\d+\.\d+\.\d+) -->(\n?)((?:(?!<!--)[\s\S])*)<!-- end -->(\n?)/g,
    (_, when, since, block, words, after) => (atLeast(version, since) === (when === "from") ? words : "") + (block ? "" : after),
  );
  const left = text.match(/<!--.*/);
  if (left) throw new Error(`docs/${page}.md has "${left[0]}", which isn't <!-- from 1.2.3 -->…<!-- end --> or <!-- before 1.2.3 -->…<!-- end -->`);
  return text;
}
