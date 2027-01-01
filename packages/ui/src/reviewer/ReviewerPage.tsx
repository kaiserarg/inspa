/** Gets the design this page is for, and checks that the browser finds the address its pages are on before showing any. */
import { type ReviewedDesign, Reviewer } from "@inspa/editor/reviewer";
import { useEffect, useState } from "react";

type Shown = { is: "opening" } | { is: "design"; design: ReviewedDesign } | { is: "gone" } | { is: "unreachable" };

async function open(): Promise<Shown> {
  let design: ReviewedDesign;
  try {
    const r = await fetch("/design.json");
    if (!r.ok) return { is: "gone" };
    design = (await r.json()) as ReviewedDesign;
  } catch {
    return { is: "gone" };
  }
  // The pages are on a name of their own under `localhost`, which not every browser looks for on this computer. On this
  // page's own name they would be too close to Inspa, so there is no second way.
  try {
    await fetch(design.pages[0]!.url, { mode: "no-cors", credentials: "omit" });
  } catch {
    return { is: "unreachable" };
  }
  return { is: "design", design };
}

export function ReviewerPage() {
  const [shown, setShown] = useState<Shown>({ is: "opening" });
  useEffect(() => {
    let here = true;
    void open().then((s) => here && setShown(s));
    return () => {
      here = false;
    };
  }, []);
  const title = shown.is === "design" ? shown.design.title : null;
  useEffect(() => {
    if (title) document.title = `${title} · Inspa`;
  }, [title]);

  if (shown.is === "opening") return null;
  if (shown.is === "design") return <Reviewer design={shown.design} />;
  return shown.is === "gone" ? (
    <Note title="This design isn't open any more">Open its file again with Inspa.</Note>
  ) : (
    <Note title="This browser can't show the design">Open this page's address in Chrome, Edge or Firefox instead.</Note>
  );
}

const Note = ({ title, children }: { title: string; children: string }) => (
  <main className="rv-note" role="alert">
    <h1>{title}</h1>
    <p>{children}</p>
  </main>
);
