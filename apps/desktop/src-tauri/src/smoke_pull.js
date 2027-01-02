// What the smoke build runs on a launcher page opened by an inspa:// link (smoke.rs puts it into the page). It reads
// the screen of packages/ui/src/launcher/screens/open-pull/, whose test runs this file, so the two can't drift apart.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- smoke.rs and the test call it
async function smokePull(pressOpen, sleep, report) {
  const dialog = () => document.querySelector("[data-testid=open-pull]");
  const text = (selector) => dialog()?.querySelector(selector)?.textContent.trim() ?? null;
  /** The button that goes on to the editor, not the Review beside it. While it asks GitHub, and when there is a problem, there is none. */
  const go = () => [...(dialog()?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "Edit");
  for (let i = 0; i < 150 && !go() && !text("[role=alert]"); i++) await sleep(200);
  const facts = Object.fromEntries([...(dialog()?.querySelectorAll("dt") ?? [])].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent ?? null]));
  await report("pull-confirm", {
    href: location.href,
    shown: Boolean(go()),
    title: text(".hm-pull-title"),
    facts,
    warning: text("#hm-pull-runs"),
    problem: text("[role=alert]"),
    focused: document.activeElement?.textContent ?? null,
  });
  if (!pressOpen || !go()) return;
  go().click();
  // The tab in front: another project's tab can be open behind the question.
  const tab = () => document.querySelector("[data-testid=tab-frame][data-active]");
  for (let i = 0; i < 900 && !tab(); i++) await sleep(200);
  await report("editor", { href: tab()?.src ?? null, inTab: Boolean(tab()) });
  await report("done", {});
}
