/**
 * Variants with several uses of one component picked: the value they share, or "Mixed" in grey, and a pick writes it
 * at each of them as one step. Shown only when all are the same component and the page says where each is used.
 */
import { useEffect, useRef, useState } from "react";
import { type ElementRef, useOverlay } from "../overlay/selection.js";
import { useCommands } from "../stores.js";
import { multiTitle, sameKind } from "./context.js";
import { editTitle } from "./edits.js";
import type { VariantGroupLite, VariantRow, WrittenProp } from "./propsCommands.js";
import { VariantField } from "./Variants.js";
import { variantName, variantPick, variantShown } from "./variantModel.js";

const plain = (src: string) => src.split("#")[0]!;

export function SharedVariants({ els, route }: { els: readonly ElementRef[]; route?: string }) {
  const { getVariants, setVariants } = useCommands();
  const rev = useOverlay((s) => s.rev);
  const same = els.every((e) => e.isComponent && e.usage && e.name === els[0]!.name);
  const uses = same ? [...new Map(els.map((e) => [plain(e.usage!), e.usage!])).values()] : [];
  const srcs = uses.join("|");
  const places = uses.map(plain).join("|");
  const [read, setRead] = useState<{ places: string; groups: VariantGroupLite[] } | null>(null);
  /** What was picked and isn't read back from the code yet, by prop. */
  const [picked, setPicked] = useState<ReadonlyMap<string, WrittenProp | undefined>>(new Map());
  const [note, setNote] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const edits = useRef({ made: 0, saving: 0 });

  useEffect(() => {
    if (!getVariants || !srcs) return;
    let live = true;
    const { made } = edits.current;
    Promise.all(srcs.split("|").map(async (src) => (await getVariants(src)).find((g) => plain(g.src) === plain(src)))).then(
      (groups) => {
        if (!live) return;
        const all = groups.filter((g) => g !== undefined);
        setRead({ places, groups: all.length === groups.length ? all : [] });
        if (made === edits.current.made && !edits.current.saving) setPicked(new Map());
      },
      // The page is behind the code for a moment after an edit: what was read stays until it is read again.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [getVariants, srcs, places, version, rev]);

  useEffect(() => {
    setNote(null);
    setPicked(new Map());
  }, [places]);

  if (!srcs || read?.places !== places || !read.groups.length) return null;

  const groups = read.groups;
  const rows = groups[0]!.props.flatMap((first) => {
    const all = groups.map((g): VariantRow | undefined => {
      const row = g.props.find((p) => p.name === first.name && p.kind === first.kind);
      if (!row || !picked.has(row.name)) return row;
      const { current: _was, ...rest } = row;
      const now = picked.get(row.name);
      return now ? { ...rest, current: now } : rest;
    });
    return all.every((r) => r !== undefined) ? [all] : [];
  });
  if (!rows.length) return null;

  const pick = async (all: readonly VariantRow[], choice: string) => {
    const name = all[0]!.name;
    const writes = all.flatMap((row, i) => {
      const group = groups[i]!;
      const { value } = variantPick(row, choice, group.spreads);
      if (choice === variantShown(row) || (value.kind === "remove" && !row.current)) return [];
      return [{ src: group.src, name, value, expect: row.current?.value ?? null }];
    });
    if (!setVariants || !writes.length) return;
    setNote(null);
    setPicked((p) =>
      new Map(p).set(
        name,
        variantPick(
          all[0]!,
          choice,
          groups.some((g) => g.spreads),
        ).next,
      ),
    );
    edits.current.made++;
    edits.current.saving++;
    try {
      const was = variantShown(all[0]!);
      const before = isMixed(all) ? "Mixed" : (was ?? "Default");
      await setVariants({
        writes,
        title: editTitle(sameKind(els) ?? multiTitle(els.length), variantName(name), before, choice || "Default"),
        ...(route ? { route } : {}),
      });
    } catch (e) {
      setPicked((p) => new Map([...p].filter(([k]) => k !== name)));
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      edits.current.saving--;
      setVersion((v) => v + 1);
    }
  };

  return (
    <div className="v-sec" data-testid="editor-variants" data-component={els[0]!.name}>
      <span className="v-sh">Variants</span>
      {rows.map((all) => (
        <VariantField
          key={all[0]!.name}
          // One worked out in the code can't be written for all of them.
          row={all.find((r) => r.current?.kind === "expression") ?? all[0]!}
          mixed={isMixed(all)}
          disabled={!setVariants}
          onPick={(choice) => void pick(all, choice)}
        />
      ))}
      {note && (
        <p className="ed-insp-note" role="status" data-testid="editor-variants-note">
          {note}
        </p>
      )}
    </div>
  );
}

const isMixed = (all: readonly VariantRow[]): boolean => all.some((r) => variantShown(r) !== variantShown(all[0]!));
