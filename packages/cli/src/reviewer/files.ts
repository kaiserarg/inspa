/**
 * Which file of a review package an address opens, as a host for built sites would answer it. Pure: the package is in
 * memory, so there is no path on disk to get out to.
 *
 * A built app links to its pages from the root (`/cart`), while the package sits at {@link reviewPackagePath}. Such an
 * address goes to the same page inside the package.
 */
import path from "node:path";
import { type ReviewManifest, type ReviewPackage, reviewPackagePath, ROUTE_PARAM } from "@inspa/core";

export interface DesignFile {
  path: string;
  data: Buffer;
}
export type DesignAnswer = { file: DesignFile } | { redirect: string } | undefined;

/** `asPage`: the browser is opening it, not loading a part of a page. */
export type DesignFiles = (url: URL, asPage: boolean) => DesignAnswer;

const address = (file: string) => file.split("/").map(encodeURIComponent).join("/");

export function designFiles({ manifest, files }: ReviewPackage): DesignFiles {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const root = reviewPackagePath(manifest as ReviewManifest);

  return (url, asPage) => {
    let pathname: string;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return undefined;
    }
    const inside = pathname.startsWith(root);
    const wanted = inside ? pathname.slice(root.length) : `app${pathname}`;
    const at = (file: string) => ({ redirect: `${root}${address(file)}${url.search}` });

    const own = byPath.get(wanted);
    if (own) return inside ? { file: own } : at(wanted);
    if (wanted.endsWith("/")) {
      const index = byPath.get(`${wanted}index.html`);
      if (index) return inside ? { file: index } : at(wanted);
    } else {
      // Next, React Router and TanStack Start find their route by an address that ends in a slash.
      if (byPath.has(`${wanted}/index.html`)) return at(`${wanted}/`);
      const html = byPath.get(`${wanted}.html`);
      if (html) return inside ? { file: html } : at(wanted);
    }
    // One app answers every route itself: its page opens there, as a page of the design does.
    if (manifest.kind === "spa" && asPage && !path.posix.extname(pathname) && byPath.has("app/index.html")) {
      const query = new URLSearchParams(url.search);
      query.set(ROUTE_PARAM, `/${wanted.replace(/^app\/?/, "")}`);
      return { redirect: `${root}app/index.html?${query}` };
    }
    return undefined;
  };
}
