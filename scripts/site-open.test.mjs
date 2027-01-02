// @vitest-environment jsdom
// The website's open.html: what it accepts after the #, and what it then shows. The rules are the app's
// (apps/desktop/src-tauri/src/deep_link.rs).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appLink, isPhone, parsePull } from "../site/src/open-link.js";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148";

describe("the address of open.html", () => {
  it.each([
    ["#acme/site/pull/12", "inspa://open?v=1&host=github.com&owner=acme&repo=site&pr=12"],
    ["#Acme-Co/my.app_2-x/pull/999999999", "inspa://open?v=1&host=github.com&owner=Acme-Co&repo=my.app_2-x&pr=999999999"],
    [`#${"a".repeat(39)}/${"r".repeat(100)}/pull/1`, `inspa://open?v=1&host=github.com&owner=${"a".repeat(39)}&repo=${"r".repeat(100)}&pr=1`],
  ])("takes %s", (hash, link) => {
    expect(appLink(parsePull(hash))).toBe(link);
  });

  it.each([
    "",
    "#",
    "#main",
    "#acme/site",
    "#acme/site/pull",
    "#acme/site/pull/",
    "#acme/site/pull/12/",
    "#acme/site/pull/12/files",
    "#/acme/site/pull/12",
    "#acme/site/issues/12",
    "#acme/site/Pull/12",
    "#-acme/site/pull/1",
    "#acme-/site/pull/1",
    "#a--b/site/pull/1",
    "#a_b/site/pull/1",
    `#${"a".repeat(40)}/site/pull/1`,
    "#acme/../pull/1",
    "#acme/.git/pull/1",
    "#acme/-x/pull/1",
    "#acme/site.git/pull/1",
    `#acme/${"r".repeat(101)}/pull/1`,
    "#acme/site/pull/0",
    "#acme/site/pull/012",
    "#acme/site/pull/-1",
    "#acme/site/pull/1e3",
    "#acme/site/pull/1234567890",
    "#acme/site/pull/12\n",
    "#acme/site/pull/12?x=1",
    "#acme/site&repo=other/pull/1",
    "#acme/site%2Fx/pull/1",
    "#аcme/site/pull/1",
    "#<img src=x>/site/pull/1",
  ])("refuses %j", (hash) => {
    expect(parsePull(hash)).toBeNull();
  });

  it("knows a phone or tablet from a computer", () => {
    expect(isPhone({ userAgent: IPHONE })).toBe(true);
    expect(isPhone({ userAgent: "Mozilla/5.0 (Linux; Android 15) Mobile" })).toBe(true);
    expect(isPhone({ userAgent: MAC, maxTouchPoints: 5 })).toBe(true);
    expect(isPhone({ userAgent: MAC, maxTouchPoints: 0 })).toBe(false);
    expect(isPhone({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", maxTouchPoints: 10 })).toBe(false);
  });
});

describe("open.html", () => {
  const body = readFileSync(join(process.cwd(), "site/src/open.html"), "utf8");
  const $ = (id) => document.getElementById(id);
  const open = async (hash, userAgent = MAC) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
    history.replaceState(null, "", `/open.html${hash}`);
    document.body.innerHTML = `<a class="skip" href="#main">Skip to the page</a>${body}`;
    vi.resetModules();
    await import("../site/src/open.js");
  };
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("offers to open the pull request, to get Inspa, and says what to do after installing", async () => {
    await open("#acme/site/pull/12");
    expect($("open-good").hidden).toBe(false);
    expect($("open-bad").hidden).toBe(true);
    expect($("open-what").textContent).toBe("acme/site #12");
    expect($("open-app").hidden).toBe(false);
    expect($("open-app").getAttribute("href")).toBe("inspa://open?v=1&host=github.com&owner=acme&repo=site&pr=12");
    expect($("open-good").textContent).toContain("Get Inspa");
    expect($("open-after").textContent).toContain("press this link again");
    expect($("open-phone").hidden).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows a sentence and no button for a bad address", async () => {
    await open("#acme/site/pull/nope");
    expect($("open-good").hidden).toBe(true);
    expect($("open-bad").hidden).toBe(false);
    expect($("open-bad").querySelector("a, button")).toBeNull();
    expect($("open-app").hasAttribute("href")).toBe(false);
  });

  it("says on a phone that Inspa needs a computer, and has no button that can't work", async () => {
    await open("#acme/site/pull/12", IPHONE);
    expect($("open-phone").hidden).toBe(false);
    expect($("open-phone").textContent).toContain("Mac or Windows computer");
    expect($("open-app").hidden).toBe(true);
  });

  it("keeps the address when the skip link is pressed", async () => {
    await open("#acme/site/pull/12");
    document.querySelector(".skip").click();
    expect(location.hash).toBe("#acme/site/pull/12");
    expect(document.activeElement).toBe($("main"));
  });

  it("follows a new address in the same tab", async () => {
    await open("#acme/site/pull/12");
    history.replaceState(null, "", "/open.html#bad");
    dispatchEvent(new HashChangeEvent("hashchange"));
    expect($("open-app").hasAttribute("href")).toBe(false);
    expect($("open-bad").hidden).toBe(false);
  });
});
