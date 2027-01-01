/** What the agent said, with its `code` and **bold** drawn. */
export function Said({ text }: { text: string }) {
  const parts = text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/);
  return <>{parts.map((p, i) => (i % 2 === 0 ? p : p.startsWith("`") ? <code key={i}>{p.slice(1, -1)}</code> : <b key={i}>{p.slice(2, -2)}</b>))}</>;
}
