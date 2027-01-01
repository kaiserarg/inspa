/**
 * A message that only asks to keep what came with it ("save these to context", with two pictures or a pasted call). Inspa
 * does that itself, at once. Anything else said, or anything unclear, is for the AI, which can save too.
 */
export interface SaveRequest {
  links: string[];
  /** The rest of the message: pasted words. */
  text: string;
}

const LINK = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/gi;
const THINGS =
  "this|these|that|those|them|it|all|both|everything|of|the|my|our|a|an|and|here|following|above|below|attached|uploaded|pasted|two|three|four|one|" +
  "pictures?|pics?|images?|photos?|screenshots?|files?|links?|urls?|pages?|websites?|text|words|notes?|transcripts?|calls?|meetings?|recordings?|videos?|references?|docs?|documents?|briefs?|pdfs?|stuff|things?";
const WHO = "this design(?:'s)?|(?:the |this |my |our )?(?:whole |entire )?project(?:'s)?|(?:all|every) designs?";
const ASKS = new RegExp(
  `^(?:(?:please|ok(?:ay)?|hey|now|just|can you|could you|i want you to)[, ]+)*(?:save|add|put|keep|store|upload|copy|include)(?: (?:${THINGS}))* ` +
    `(?:to|in|into|as|for|under)(?: (?:the|my|our|saved|your|(?:${WHO})))* context(?: tab)?(?: (?:for|of|in|to|with) (?:${WHO}))?(?:[, ]+(?:please|thanks|thank you))*$`,
  "i",
);
/** A line that asks for something more. */
const MORE = /^(?:then|and|now|also|next|after|please|can you|could you|make|build|create|change|use|redesign|add|update)\b/i;
/** Pasted words are long, or have a few lines; a short line is as likely a second request. */
const isPasted = (text: string) => text.length > 200 || text.split("\n").filter((l) => l.trim()).length > 2;

const words = (line: string) =>
  line
    .replace(LINK, " ")
    .replace(/[\s:.!?-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** What to save, when saving is all `message` asks. All of it is empty when it only speaks of what is attached. */
export function saveRequest(message: string): SaveRequest | null {
  const lines = message.trim().split("\n");
  const said = lines.flatMap((l, i) => (l.trim() ? [i] : []));
  if (!said.length) return null;
  // Said first or last, around what was pasted; or before a colon, with the words after it.
  let at = [said[0]!, said.at(-1)!].find((i) => ASKS.test(words(lines[i]!)));
  let told = at !== undefined && lines[at]!.trim().endsWith(":");
  if (at === undefined) {
    const [ask, ...after] = lines[said[0]!]!.split(/:\s+/);
    if (!after.length || !ASKS.test(words(ask!))) return null;
    at = said[0]!;
    lines.splice(at, 1, `${ask}:`, after.join(": "));
    told = true;
  }
  const beside = lines[at]!.match(LINK) ?? [];
  const rest = lines
    .filter((_, i) => i !== at)
    .join("\n")
    .trim();
  // Addresses and nothing else are links; an address inside pasted words stays there.
  const onlyLinks = !rest.replace(LINK, "").trim();
  const text = onlyLinks ? "" : rest;
  if (text) {
    const kept = text.split("\n").filter((l) => l.trim());
    if (!told && !isPasted(text)) return null;
    if ([kept[0]!, kept.at(-1)!].some((l) => l.trim().length < 200 && MORE.test(l.trim()))) return null;
  }
  const links = [...new Set([...beside, ...(onlyLinks ? (rest.match(LINK) ?? []) : [])])];
  return { links, text };
}
